// An alert names an event; the app opens that event's page by finding it in GET /brief for the same answers.
// Spec: "Tapping an alert opens that event's page" and "alerts match the brief the user sees in the app".
// Every withdrawal the collectors see is stored, big or small, on any tracked pool, and the brief loads only
// the newest MAX_MARKET market rows of all tokens, so small withdrawals on other pools can push the event an
// alert just named out of the brief it is looked up in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "../src/devices";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-14T12:00:00.000Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

describe("an alert's event is in the brief the app looks it up in", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it("a followed 40% JUP move that was just pushed is still in GET /brief after 300 small withdrawals on another pool", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const add = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)`);
    const at = (minAgo: number) => new Date(NOW.getTime() - minAgo * 60_000).toISOString();
    add.run("pm_jup", "price_move", at(90), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), at(90));
    // 300 dust withdrawals (USD 100, far below the ranker's floor) on the SOL pool, all newer than the move.
    for (let i = 0; i < 300; i++) {
      add.run(`lw_dust_${i}`, "liquidity_withdrawal", at(80 - i * 0.2), JSON.stringify({ token: "SOL", pool: "2AwaoV78Lvqb8u3YQdpJmG9rCGvaqP1n4g39T238TUad" }),
        JSON.stringify({ source: "coingecko", amountUsd: 100 }), at(80 - i * 0.2));
    }
    await register(env, { token: TOKEN, profile }, NOW);
    const sent: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { data: { eventId: string } }[];
      sent.push(...msgs.map((m) => m.data.eventId));
      return new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    expect(await sendPushes(env, NOW, f)).toBe(1);
    expect(sent).toEqual(["pm_jup"]);

    // The app, tapping that alert, looks the event up in the brief for the same answers (followedTokens JUP).
    const res = await worker.fetch(new Request("https://x/brief?token=JUP"), env);
    const brief = (await res.json()) as { push: string | null; items: { event: { id: string } }[] };
    expect(brief.items.map((i) => i.event.id)).toContain("pm_jup");
  });
});
