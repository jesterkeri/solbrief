// Token checker, adversary round 38. Spec: "the 42 candles that had closed when the Worker read CoinGecko's answer;
// every Worker answer, a cached one too, says when it was read". handleProxy takes `now` when the request ARRIVES and
// uses it as X-Read-At and as the cache row's read time, but the CoinGecko call goes out only after the lease, the prune
// and the budget writes (each a D1 round trip). A request that arrives just before a 4-hour boundary, and whose call goes
// out just after it, gets an answer whose newest closed candle (the one that ended at the boundary) the app is told was
// still open: X-Read-At is earlier than the read. The saved copy keeps that early time for its whole 15 minutes, so the
// app drops a candle that had closed and says part of the week is missing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL = "C8MRVea8EVmu91wRKL7qF3McdHk4FSyX9GjAL7L5oaSB";
const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const chart = { data: { attributes: { ohlcv_list: [] } }, meta: { base: { address: JUP } } };

// A D1 whose housekeeping delete (the prune that runs before the budget write) takes `ms` of (fake) time: the clock
// moves on while the statement waits. The budget write itself stays fast, so the budget's own minute check passes.
const slowPruneD1 = (db: D1Database, ms: number): D1Database => {
  let slowed = false;
  const wrap = (s: any, sql: string): any => ({
    bind: (...a: unknown[]) => wrap(s.bind(...a), sql),
    first: async () => s.first(),
    run: async () => {
      if (!slowed && sql.startsWith("DELETE FROM cache WHERE key IN")) {
        slowed = true;
        vi.setSystemTime(Date.now() + ms);
      }
      return s.run();
    },
    all: async () => s.all(),
  });
  return { prepare: (sql: string) => wrap(db.prepare(sql), sql) } as unknown as D1Database;
};

describe("X-Read-At is the time of the CoinGecko read, not of the request's arrival", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("a request that arrives 1 s before a 4-hour boundary and reads CoinGecko 4 s after it is dated after the boundary", async () => {
    const boundary = Date.parse("2026-12-19T12:00:00Z");
    vi.setSystemTime(boundary - 1000);
    const { db } = makeD1();
    let readAtFetch = 0;
    const f = vi.fn(async () => {
      readAtFetch = Date.now();
      return new Response(JSON.stringify(chart));
    });
    const res = await handleProxy(
      env(slowPruneD1(db, 5000)),
      "chart",
      u(`/coingecko/chart?pool=${POOL}&token=${JUP}`),
      f as unknown as typeof fetch,
    );
    expect(res.status).toBe(200);
    // The call went out after the boundary...
    expect(readAtFetch).toBeGreaterThanOrEqual(boundary);
    // ...so the answer must not say it was read before it: the candle that ended at the boundary had closed.
    expect(Number(res.headers.get("x-read-at"))).toBeGreaterThanOrEqual(Math.floor(boundary / 1000));
    // And the saved copy served later says the same.
    vi.setSystemTime(boundary + 60_000);
    const again = await handleProxy(
      env(db),
      "chart",
      u(`/coingecko/chart?pool=${POOL}&token=${JUP}`),
      f as unknown as typeof fetch,
    );
    expect(again.headers.get("x-cache")).toBe("HIT");
    expect(Number(again.headers.get("x-read-at"))).toBeGreaterThanOrEqual(Math.floor(boundary / 1000));
  });
});
