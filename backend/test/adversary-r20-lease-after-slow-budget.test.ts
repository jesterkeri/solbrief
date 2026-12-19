// Token checker, adversary round 20. Spec: "one refresh per key at a time across isolates". takeLease checks that the
// call can still finish inside the 30 s lease (it refuses when D1 took so long that `now + LEASE - CALL_MAX` has passed),
// but it checks BEFORE the prune and the budget statements run. A D1 that is slow on those (here: the budget write
// takes 25 s) lets the call go out at 25 s into a 30 s lease, and it runs up to 8 s. At 30 s another isolate takes the
// expired lease and calls CoinGecko for the same key while the first call is still in flight.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const okBody = { data: { id: `solana_${JUP}`, attributes: { address: JUP, symbol: "JUP" } } };

// A D1 whose first budget write takes `ms` of (fake) time: the clock moves on while the statement waits.
const slowBudgetD1 = (db: D1Database, ms: number): D1Database => {
  let slowed = false;
  const wrap = (s: any, key?: unknown): any => ({
    bind: (...a: unknown[]) => wrap(s.bind(...a), a[0]),
    first: async () => s.first(),
    run: async () => {
      if (!slowed && typeof key === "string" && key.startsWith("budget:")) {
        slowed = true;
        vi.setSystemTime(Date.now() + ms);
      }
      return s.run();
    },
    all: async () => s.all(),
  });
  return { prepare: (sql: string) => wrap(db.prepare(sql)) } as unknown as D1Database;
};

// An upstream call lasts at most 8 s (coingecko.ts timeoutMs), so two calls for one key that start less than that apart
// were in flight together.
const CALL_MS = 8000;

describe("the lease and a D1 that is slow after the lease was taken", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  const run = async (stallMs: number) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeD1();
    const starts: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const f = vi.fn(async () => {
      starts.push(Date.now());
      await gate;
      return new Response(JSON.stringify(okBody));
    }) as unknown as typeof fetch;

    // Isolate A arrives at 12:00:10; D1 stalls `stallMs` on its budget write, so its call goes out that much later.
    vi.setSystemTime(new Date("2026-12-18T12:00:10Z"));
    const a = await import("../src/proxy");
    const first = a.handleProxy(env(slowBudgetD1(db, stallMs)), "token", u(`/coingecko/token?address=${JUP}`), f);
    // A's call has gone out, or A has given up without one (the fix: too late for its lease, so no call).
    await Promise.race([
      vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1), { timeout: 2000 }).catch(() => undefined),
      first.catch(() => undefined),
    ]);

    // Isolate B (its own module state) asks for the same key at 12:00:40, 30 s after A's lease was taken.
    vi.setSystemTime(new Date("2026-12-18T12:00:40Z"));
    vi.resetModules();
    const b = await import("../src/proxy");
    const second = b.handleProxy(env(db), "token", u(`/coingecko/token?address=${JUP}`), f);
    await new Promise((r) => setTimeout(r, 50));
    release();
    await Promise.allSettled([first, second]);
    return starts;
  };

  it("control: with a quick D1 the second isolate calls 30 s after the first", async () => {
    const starts = await run(0);
    expect(starts).toHaveLength(2);
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(CALL_MS);
  });

  it("never has two upstream calls for one key in flight at once", async () => {
    const starts = await run(25_000);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(CALL_MS);
  });
});
