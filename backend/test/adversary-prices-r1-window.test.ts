import { describe, expect, it } from "vitest";
import { buildBrief, loadBriefEvents } from "../src/brief";
import { parsePriceMoves } from "../src/collectors/prices";
import { PRICE_TOKENS, STARTER_TOKENS } from "../src/config";
import { eventId } from "../src/id";
import { insertEvents } from "../src/store";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

// Spec: "Ranking, the brief ... behave as at 18aed49 for the old tokens." The brief loads the newest 300 market
// events of the last 7 days (MAX_MARKET in src/brief.ts) whatever token they are about. With 3 tokens that cap
// was never reached inside a week; with 12 tokens collecting every 15 minutes it is, so a followed JUP
// withdrawal that the brief showed at 18aed49 drops out of it days before its 7 days are up.
describe("the brief's market window with twelve tokens", () => {
  for (const [label, tokens] of [["the three tokens of 18aed49 (control)", STARTER_TOKENS], ["all twelve tokens", PRICE_TOKENS]] as const)
  it(`a JUP pool withdrawal from 4 days ago is still in the feed of someone who follows JUP, after four days of price readings of ${label}`, async () => {
    const { db } = makeD1();
    const env = { DB: db } as Env;
    const now = new Date("2026-12-15T12:00:00.000Z");
    const day = 86_400_000, run = 15 * 60_000;
    const withdrawalAt = new Date(now.getTime() - 4 * day);
    const jup = STARTER_TOKENS.find((t) => t.symbol === "JUP")!;
    const w: Event = { id: await eventId("lw", jup.pool, "tx-4-days-ago"), type: "liquidity_withdrawal", observedAt: withdrawalAt.toISOString(),
      subject: { token: "JUP", pool: jup.pool }, evidence: { source: "coingecko", txSignature: "tx-4-days-ago", amountUsd: 60_000, url: "https://solscan.io/tx/tx-4-days-ago" } };
    await insertEvents(env, [w]);
    // The collector's own parser, every 15 minutes for 4 days; each token's 24 h move is a slow wave (+-7 %)
    // so it crosses a few 4-point buckets a day, as a real token does.
    const ids = tokens.map((t) => t.coingeckoId);
    let stored = 0;
    for (let at = withdrawalAt.getTime() + run; at <= now.getTime(); at += run) {
      const json: Record<string, unknown> = {};
      ids.forEach((id, i) => {
        json[id] = { usd: 1 + i, usd_24h_change: 7 * Math.sin((2 * Math.PI * at) / (30 * 3_600_000) + i), last_updated_at: Math.floor(at / 1000) };
      });
      stored += await insertEvents(env, await parsePriceMoves(json, new Date(at)));
    }
    // Called as GET /brief calls it since push alerts: with the person's own tokens.
    const loaded = await loadBriefEvents(env, now, ["JUP"]);
    const brief = buildBrief({ followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] }, loaded, now, false);
    // eslint-disable-next-line no-console
    console.log(`price events stored in 4 days: ${stored}, loaded by the brief: ${loaded.length}`);
    expect(brief.items.some((i) => i.event.id === w.id)).toBe(true);
  });
});
