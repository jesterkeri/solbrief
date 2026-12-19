// Token checker, adversary round 14. Spec: "the open routes share a budget of at most 30 CoinGecko calls in any 60
// seconds ... across isolates". takeBudget reads the clock once (the minute slot its call is counted in) and then runs
// two D1 statements (the minute row, the day row) before the call goes out. A request whose D1 write is slow at a minute
// edge reads the old minute, waits, and its call goes out in the NEW minute, counted in the old minute's row, which
// the new minute's own 30 calls did not see. Here only the budget statements of one request are slow (r6 slowed all
// of them, so the clock was read after the wait).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy, OPEN_BUDGET } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const env = (db: D1Database) =>
  ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  for (; n > 0n; n /= 58n) s = B58[Number(n % 58n)] + s;
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}
const addr = (seed: number) =>
  b58(
    Uint8Array.from({ length: 32 }, (_, i) =>
      i === 0 ? 7 : i === 1 ? seed >> 8 : i === 2 ? seed & 255 : 9 + i,
    ),
  );

// A D1 whose budget counter statements wait for `gate`: a write that D1 answers slowly.
const slowBudgetD1 = (
  db: D1Database,
  gate: Promise<void>,
  reached: () => void,
): D1Database => {
  const wrap = (s: any, key?: unknown): any => ({
    bind: (...a: unknown[]) => wrap(s.bind(...a), a[0]),
    first: async () => s.first(),
    run: async () => {
      if (typeof key === "string" && key.startsWith("budget:")) {
        reached();
        await gate;
      }
      return s.run();
    },
    all: async () => s.all(),
  });
  return {
    prepare: (sql: string) => wrap(db.prepare(sql)),
  } as unknown as D1Database;
};

describe("the per-minute upstream budget and a slow budget write at a minute edge", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("a call counted in the old minute but sent in the new one cannot make 31 calls in 60 seconds", async () => {
    const { db } = makeD1();
    const times: number[] = [];
    const f = vi.fn(async () => {
      times.push(Date.now());
      return new Response(JSON.stringify({ data: { id: "x" } }));
    }) as unknown as typeof fetch;
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let reached!: () => void;
    const atBudget = new Promise<void>((r) => {
      reached = r;
    });

    // One request reaches the budget in the last second of 12:00 and its counter write is slow.
    vi.setSystemTime(new Date("2026-12-18T12:00:59.500Z"));
    const slow = handleProxy(
      env(slowBudgetD1(db, gate, reached)),
      "token",
      u(`/coingecko/token?address=${addr(900)}`),
      f,
    );
    await atBudget;

    // The next minute's 30 calls go out meanwhile.
    vi.setSystemTime(new Date("2026-12-18T12:01:01Z"));
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++)
      await handleProxy(
        env(db),
        "token",
        u(`/coingecko/token?address=${addr(i)}`),
        f,
      );
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);

    // D1 answers the slow write; the call goes out at 12:01:02.
    vi.setSystemTime(new Date("2026-12-18T12:01:02Z"));
    release();
    await slow;

    const first = Math.min(...times);
    expect(times.filter((t) => t < first + 60_000).length).toBeLessThanOrEqual(
      OPEN_BUDGET.perMinute,
    );
  });
});
