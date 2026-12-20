// Token checker, adversary round 43. Spec: "Figures the Worker serves from its saved copy (STALE) say the time they were
// read. When a refresh fails, the earlier answer is not presented as current." and "Real data or a clear error; never a
// ... wrongly labelled number".
// handleProxy reads the cache (miss), then asks refresh() for the lease. If another request stored a fresh answer for the
// key between those two steps (another isolate, or this one: its inFlight entry is already gone), takeLease refuses (a
// fresh answer exists), and refresh() falls to its stale branch, whose query (expires_at > now - STALE_OK) also matches
// the FRESH row. The answer is sent as X-Cache: STALE, Cache-Control: no-store, so the phone tells the person the figures
// "could not be refreshed just now" and dates the verdict as an old copy, for an answer read a moment ago.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const tokenBody = { data: { id: `solana_${JUP}`, attributes: { address: JUP, symbol: "JUP" } } };

// A D1 whose first token-answer lookup is slow: it reads the cache at once (a miss), but its answer reaches the caller only
// after `whileWaiting` has run, as a D1 round trip can be slower than another request's whole refresh.
const slowFirstLookup = (db: D1Database, whileWaiting: () => Promise<void>): D1Database => {
  let held = false;
  const wrap = (s: any, sql: string): any => ({
    bind: (...a: unknown[]) => wrap(s.bind(...a), sql),
    first: async () => {
      const row = await s.first();
      if (!held && sql.startsWith("SELECT body, expires_at FROM cache WHERE key = ?1 AND expires_at > ?2")) {
        held = true;
        await whileWaiting();
      }
      return row;
    },
    run: async () => s.run(),
    all: async () => s.all(),
  });
  return { prepare: (sql: string) => wrap(db.prepare(sql), sql) } as unknown as D1Database;
};

describe("a fresh answer stored while a request was about to take the lease", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());

  it("is served as what it is, not as a saved STALE copy", async () => {
    vi.setSystemTime(Date.parse("2026-12-19T12:00:00Z"));
    const { db } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify(tokenBody)));
    const url = u(`/coingecko/token?address=${JUP}`);
    // Request B looks in the cache first and finds nothing...
    const second = await handleProxy(
      env(
        slowFirstLookup(db, async () => {
          // ...then request A (the isolate that held the lease) refreshes the key and stores its answer, all before B
          // gets to ask for the lease.
          const a = await handleProxy(env(db), "token", url, f as unknown as typeof fetch);
          expect(a.headers.get("x-cache")).toBe("MISS");
        }),
      ),
      "token",
      url,
      f as unknown as typeof fetch,
    );
    expect(second.status).toBe(200);
    // One CoinGecko call served both: B used A's answer, which is as old as the moment it was read.
    expect(f).toHaveBeenCalledTimes(1);
    expect(second.headers.get("x-cache")).not.toBe("STALE");
    expect(second.headers.get("cache-control")).not.toBe("no-store");
  });
});
