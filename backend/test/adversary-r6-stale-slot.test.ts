// Token checker, adversary round 6. "At most 30 CoinGecko calls in any 60 seconds": handleProxy reads the clock once,
// when the request arrives, and takeBudget counts the call in the minute slot of THAT reading. takeLease lets a
// request go on up to 20 s after it arrived (CALL_MAX), so a request that arrived at 12:00:59 and was slowed by D1
// counts its call in the 12:00 slot after the 12:01 slot has already spent its 30. All of them reach CoinGecko
// inside a few seconds.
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
const addr = (seed: number) => b58(Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 7 : i === 1 ? seed >> 8 : i === 2 ? seed & 255 : 9 + i)));

// A D1 whose every statement waits for `gate`: a request that D1 answers slowly.
type Stmt = { bind: (...a: unknown[]) => Stmt; first: () => Promise<unknown>; run: () => Promise<unknown>; all: () => Promise<unknown> };
const slowD1 = (db: D1Database, gate: Promise<void>): D1Database => {
  const wrap = (s: any): Stmt => ({
    bind: (...a) => wrap(s.bind(...a)),
    first: async () => { await gate; return s.first(); },
    run: async () => { await gate; return s.run(); },
    all: async () => { await gate; return s.all(); },
  });
  return { prepare: (sql: string) => wrap(db.prepare(sql)) } as unknown as D1Database;
};

describe("the per-minute upstream budget and a slow request", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("a request that arrived in the previous minute cannot add calls beyond 30 in 60 seconds", async () => {
    const { db } = makeD1();
    const times: number[] = [];
    const f = vi.fn(async () => { times.push(Date.now()); return new Response(JSON.stringify({ data: { id: "x" } })); }) as unknown as typeof fetch;
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });

    // Five requests arrive in the last second of 12:00 and wait on a slow D1.
    vi.setSystemTime(new Date("2026-12-18T12:00:59Z"));
    const slow = Array.from({ length: 5 }, (_, i) =>
      handleProxy(env(slowD1(db, gate)), "token", u(`/coingecko/token?address=${addr(100 + i)}`), f));

    // Two seconds later the next minute's 30 calls go out at once.
    vi.setSystemTime(new Date("2026-12-18T12:01:01Z"));
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(i)}`), f);
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);

    // D1 answers the slow ones (still inside the 20 s the lease allows).
    vi.setSystemTime(new Date("2026-12-18T12:01:02Z"));
    release();
    await Promise.all(slow);

    const first = Math.min(...times);
    expect(times.filter((t) => t < first + 60_000).length).toBeLessThanOrEqual(OPEN_BUDGET.perMinute);
  });
});
