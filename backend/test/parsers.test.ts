import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLatest } from "../src/collectors/npm";
import { parseLiquidity } from "../src/collectors/liquidity";
import { parsePriceMoves } from "../src/collectors/prices";
import { parseList, toEvent } from "../src/collectors/superteam";
import { STARTER_TOKENS, WATCHED_PACKAGES } from "../src/config";
import { EVENT_ID_RE, eventId } from "../src/id";

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));

describe("event ids", () => {
  it("match the memo/deep-link regex, are deterministic and differ per key", async () => {
    const a = await eventId("lw", "pool", "tx1");
    expect(a).toMatch(EVENT_ID_RE);
    expect(a).toMatch(/^lw_[0-9a-f]{32}$/);
    expect(await eventId("lw", "pool", "tx1")).toBe(a);
    expect(await eventId("lw", "pool", "tx2")).not.toBe(a);
  });
});

describe("liquidity parser (CoinGecko docs example, not live)", () => {
  it("maps a remove event", async () => {
    const ev = await parseLiquidity(fx("cg_liquidity_events.docs_example.json"), STARTER_TOKENS[0]!);
    expect(ev).toHaveLength(1);
    const e = ev[0]!;
    expect(e.id).toMatch(EVENT_ID_RE);
    expect(e.type).toBe("liquidity_withdrawal");
    expect(e.evidence.amountUsd).toBeCloseTo(38593.231589);
    expect(e.evidence.txSignature).toBe("ya1EoX4PYj6vh3h5iVnqpXrs1K4tB2u1xsYadxU27kbKzGgfNihLgek1qSU68ws3o4VYsngpGFw4HNGqfbKaoVv");
    expect(e.observedAt).toBe("2026-10-16T10:53:26.000Z");
  });
  it("ignores add events and rejects a wrong shape", async () => {
    const j = fx("cg_liquidity_events.docs_example.json");
    j.data[0].attributes.kind = "add";
    expect(await parseLiquidity(j, STARTER_TOKENS[0]!)).toHaveLength(0);
    await expect(parseLiquidity({}, STARTER_TOKENS[0]!)).rejects.toThrow();
  });
});

describe("price parser (shape from CoinGecko docs example, not live; key remapped to a starter token)", () => {
  // Changed (disclosed, adversary rk41): the window is now the one the reading was taken in, not the
  // fetch time's, so the readings' last_updated_at move instead of the fetch time. Same checks otherwise.
  it("emits one event per token per 6h window of the reading", async () => {
    const doc = fx("cg_simple_price.docs_example.json");
    const at = (iso: string) => ({ [STARTER_TOKENS[0]!.coingeckoId]: { ...doc.bitcoin, last_updated_at: Date.parse(iso) / 1000 } });
    const now = new Date("2026-12-10T18:30:00Z");
    const ev = await parsePriceMoves(at("2026-12-10T13:30:00Z"), now);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.evidence.pctMove).toBeCloseTo(-1.4093297098441402);
    expect(ev[0]!.evidence.windowStart).toBe("2026-12-10T12:00:00.000Z");
    expect(ev[0]!.id).toMatch(EVENT_ID_RE);
    const later = await parsePriceMoves(at("2026-12-10T17:59:00Z"), now);
    expect(later[0]!.id).toBe(ev[0]!.id);
    const next = await parsePriceMoves(at("2026-12-10T18:00:00Z"), now);
    expect(next[0]!.id).not.toBe(ev[0]!.id);
  });
  it("skips null change (stale price)", async () => {
    expect(await parsePriceMoves({ [STARTER_TOKENS[0]!.coingeckoId]: { usd: 1, usd_24h_change: null } }, new Date())).toHaveLength(0);
  });
});

describe("superteam (real recorded responses)", () => {
  it("parses the list and a detail", async () => {
    const list = parseList(fx("superteam_listings.json"));
    expect(list.length).toBeGreaterThan(0);
    const e = await toEvent(fx("superteam_detail.json"));
    expect(e.id).toMatch(/^op_[0-9a-f]{32}$/);
    expect(e.type).toBe("opportunity");
    expect(e.deadline).toBe("2026-12-13T22:59:59.000Z");
    expect(e.evidence.rewardToken).toBe("USDC");
    expect(e.evidence.rewardAmount).toBe(13000);
    expect(e.requirements?.skills).toContain("Video Editing");
    expect(e.requirements?.region).toEqual(["Global"]);
    // The real listing has no requirements text but asks applicants one question.
    expect(e.requirements?.eligibility).toBe("The application asks: Add your Raenest Tag (@)");
  });
  it("leaves region absent when the listing gives none", async () => {
    const d = fx("superteam_detail.json"); d.region = null;
    expect((await toEvent(d)).requirements?.region).toBeUndefined();
  });
});

describe("npm (real recorded responses)", () => {
  it("parses latest stable", () => {
    const p = parseLatest("@solana/kit", fx("npm_latest_solana_kit.json"), new Date("2026-12-10T00:00:00Z"));
    expect(p.version).toBe("8.6.0");
    expect(p.major).toBe(8);
    expect(p.releaseUrl).toBe("https://www.npmjs.com/package/@solana/kit/v/8.6.0");
    const a = parseLatest("@coral-xyz/anchor", fx("npm_latest_coral-xyz_anchor.json"), new Date());
    expect(a.major).toBe(0);
  });
  it("rejects prereleases", () => {
    expect(() => parseLatest("x", { version: "5.1.0-experimental-1" }, new Date())).toThrow();
  });
  it("watches the five packages", () => expect(WATCHED_PACKAGES).toHaveLength(5));
});
