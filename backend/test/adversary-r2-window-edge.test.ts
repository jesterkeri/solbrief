// Token checker, adversary round 2. "At most 30 CoinGecko calls a minute": the minute budget is a calendar-minute
// counter (budget:60:<slot>), so 30 calls in the last second of one minute and 30 in the first second of the next
// are all allowed: 60 upstream calls inside 2 seconds.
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

describe("the per-minute upstream budget", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("allows no more than 30 calls in any 60 seconds, not only in each calendar minute", async () => {
    const { db } = makeD1();
    const times: number[] = [];
    const f = vi.fn(async () => { times.push(Date.now()); return new Response(JSON.stringify({ data: { id: "x" } })); }) as unknown as typeof fetch;
    let seed = 0;
    for (const at of ["2026-12-18T12:00:59Z", "2026-12-18T12:01:00Z"]) {
      vi.setSystemTime(new Date(at));
      for (let i = 0; i < OPEN_BUDGET.perMinute; i++) await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(seed++)}`), f);
    }
    const inFirstMinuteOfCalls = times.filter((t) => t < Math.min(...times) + 60_000).length;
    expect(inFirstMinuteOfCalls).toBeLessThanOrEqual(OPEN_BUDGET.perMinute);
  });
});
