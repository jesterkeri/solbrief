// Regression test for Codex's token checker review, round 3 (backend side), finding 4: an answer served from the cache
// says when it was read from CoinGecko, so the app judges which 4-hour candles had closed at that read, not when the
// answer reached the phone. Fails on b461cfb.
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const POOL = "C8MRVea8EVmu91wRKL7qF3McdHk4FSyX9GjAL7L5oaSB";
const env = (db: D1Database) =>
  ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const chart = {
  data: { attributes: { ohlcv_list: [] } },
  meta: { base: { address: JUP } },
};

afterEach(() => vi.useRealTimers());

describe("finding 4: a cached chart says when it was read", () => {
  it("a HIT carries X-Read-At, the time of the CoinGecko read, not the time it is served", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.parse("2026-12-19T11:52:00Z");
    vi.setSystemTime(t0);
    const { db } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify(chart)));
    const path = `/coingecko/chart?pool=${POOL}&token=${JUP}`;
    const r1 = await handleProxy(env(db), "chart", u(path), f as unknown as typeof fetch);
    expect(r1.headers.get("x-cache")).toBe("MISS");
    expect(Number(r1.headers.get("x-read-at"))).toBe(Math.floor(t0 / 1000));
    // Ten minutes later, within the chart's 15-minute cache.
    vi.setSystemTime(t0 + 10 * 60_000);
    const r2 = await handleProxy(env(db), "chart", u(path), f as unknown as typeof fetch);
    expect(r2.headers.get("x-cache")).toBe("HIT");
    expect(Number(r2.headers.get("x-read-at"))).toBe(Math.floor(t0 / 1000));
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("asks CoinGecko for 43 candles: the 42 closed ones of the week and the one still open", async () => {
    const { db } = makeD1();
    const seen: string[] = [];
    const f = vi.fn(async (url: string | URL | Request) => {
      seen.push(String(url));
      return new Response(JSON.stringify(chart));
    });
    await handleProxy(env(db), "chart", u(`/coingecko/chart?pool=${POOL}&token=${JUP}`), f as unknown as typeof fetch);
    expect(new URL(seen[0]!).searchParams.get("limit")).toBe("43");
  });
});
