// Token checker: a 429 is remembered 10 s (BUSY_TTL) but the key's lease is held 30 s (LEASE). In between, a retry of the
// same key finds no answer and no lease, waits ~9 s, and gets a 502 instead of a 429 (still over budget) or an answer
// (budget back in the new minute).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy, OPEN_BUDGET } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  for (; n > 0n; n /= 58n) s = B58[Number(n % 58n)] + s;
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const addr = (seed: number) => b58(Uint8Array.from({ length: 32 }, (_, i) => (seed * 31 + i * 7 + 1) % 256));
const okBody = { data: { id: "solana_x", attributes: { symbol: "X" } } };

describe("a retry after the 429 memory but inside the lease", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  // Round 2 made the minute budget hold over any 60 seconds (the calendar minute before counts too), so the 429 is
  // asked for in the minute after the calls (overAt) and the budget is back in the minute after that.
  const run = async (startAt: string, retryAt: string, overAt = startAt) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.setSystemTime(new Date(startAt));
    const { db } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify(okBody))) as unknown as typeof fetch;
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(i)}`), f);
    vi.setSystemTime(new Date(overAt));
    const over = await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(99)}`), f);
    expect(over.status).toBe(429);
    vi.setSystemTime(new Date(retryAt)); // 15 s after the 429: its 10 s memory is over, its 30 s lease is not
    const p = handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(99)}`), f);
    await vi.advanceTimersByTimeAsync(10_000);
    return p;
  };

  it("is not a 502 when the budget is back in the new minute", async () => {
    const r = await run("2026-12-18T12:00:50Z", "2026-12-18T12:02:05Z", "2026-12-18T12:01:50Z");
    expect(r.status).toBe(200);
  });

  it("is a 429 (not a 502) while still over budget", async () => {
    const r = await run("2026-12-18T12:00:20Z", "2026-12-18T12:00:35Z");
    expect(r.status).toBe(429);
  });
});
