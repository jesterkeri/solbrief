import { afterEach, describe, expect, it, vi } from "vitest";
import { collectPrices, parsePriceMoves } from "../src/collectors/prices";
import { toEvent } from "../src/collectors/superteam";
import { isoOrUndefined } from "../src/values";
import type { Env } from "../src/types";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("adversary r3: impossible calendar dates are not shifted into real ones", () => {
  it("deadline 2026-02-31 is absent, not silently 2026-03-03", () => {
    expect(isoOrUndefined("2026-02-31", "deadline")).toBeUndefined();
    expect(isoOrUndefined("2026-04-31T00:00:00Z", "deadline")).toBeUndefined();
  });
  it("a listing with deadline 2026-02-31 stores no deadline", async () => {
    const e = await toEvent({ deadline: "2026-02-31", type: "bounty" }, "some-slug");
    expect(e.deadline).toBeUndefined();
  });
});

describe("adversary r3: non-finite upstream numbers are not stored", () => {
  it("1e999 (JSON Infinity) price/pct yields no event, not a null-evidence row", async () => {
    const json = JSON.parse('{"bonk":{"usd":1e999,"usd_24h_change":1e999,"last_updated_at":1}}');
    const ev = await parsePriceMoves(json, new Date());
    // Changed after adversary rk29: the claim is "no event", so assert it (the loop asserted nothing).
    expect(ev).toEqual([]);
    for (const e of ev) {
      expect(Number.isFinite(e.evidence.pctMove)).toBe(true);
      expect(Number.isFinite(e.evidence.priceUsd)).toBe(true);
      expect(JSON.parse(JSON.stringify(e.evidence)).pctMove).not.toBeNull();
    }
  });
  it("a listing reward of 1e999 is not stored", async () => {
    const e = await toEvent(JSON.parse('{"rewardAmount":1e999,"type":"bounty"}'), "s");
    expect(e.evidence.rewardAmount === undefined || Number.isFinite(e.evidence.rewardAmount)).toBe(true);
  });
});

describe("adversary r3: a material move later in a 6h window is not lost to the first sample", () => {
  it("1% at window start then 9% fifteen minutes later: a row with |pctMove|>=8 is stored", async () => {
    const stored = new Map<string, { pct: number }>();
    const db = { prepare: () => ({ bind: (...a: unknown[]) => ({ a }) }),
      batch: async (s: { a: unknown[] }[]) => { for (const x of s) if (!stored.has(x.a[0] as string)) stored.set(x.a[0] as string, { pct: JSON.parse(x.a[4] as string).pctMove }); return s.map(() => ({ meta: { changes: 1 } })); } };
    const env = { DB: db as unknown as D1Database, COINGECKO_API_KEY: "SENTINEL_KEY_123" } as Env;
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [t, pct] of [["2026-12-10T12:00:00Z", 1], ["2026-12-10T12:15:00Z", 9]] as const) {
      vi.setSystemTime(new Date(t));
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ bonk: { usd: 1, usd_24h_change: pct, last_updated_at: Math.floor(Date.now() / 1000) } })));
      await collectPrices(env);
    }
    expect([...stored.values()].some((v) => Math.abs(v.pct) >= 8)).toBe(true);
  });
});
