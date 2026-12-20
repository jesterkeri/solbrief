// Regression tests for Codex's token checker review, round 1 (backend side): findings 7, 8 and 16.
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const OTHER = "So11111111111111111111111111111111111111112";
const env = (db: D1Database) =>
  ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const upstream = (answer: (url: string) => Response) => {
  const f = vi.fn(async (url: string | URL | Request) => answer(String(url)));
  return f as typeof f & typeof fetch;
};
const holderChart = (address: string) => ({
  data: { id: `solana_${address}`, attributes: { token_holders_list: [] } },
  meta: { token: { address } },
});

afterEach(() => vi.useRealTimers());

describe("finding 7: only a confirmed plan restriction is remembered as 'not on plan'", () => {
  // CoinGecko: 401 is a missing or invalid key (10002, 10010, 10011), 403 is access blocked; error code 10005 alone
  // means the plan does not include the endpoint (docs.coingecko.com/docs/errors-and-rate-limits).
  for (const [what, status, body] of [
    ["an invalid key (401, 10010)", 401, { status: { error_code: 10010 } }],
    ["a missing key (401, 10002)", 401, { status: { error_code: 10002 } }],
    ["access blocked (bare 403)", 403, { error: "forbidden" }],
  ] as const) {
    it(`${what} is a failure, and does not shut the other holder route for an hour`, async () => {
      const { db } = makeD1();
      const bad = upstream(() => new Response(JSON.stringify(body), { status }));
      const r1 = await handleProxy(env(db), "holders", u(`/coingecko/holders?address=${JUP}`), bad);
      expect(r1.status).not.toBe(403);
      const good = upstream((url) => new Response(JSON.stringify(holderChart(url.includes(OTHER) ? OTHER : JUP))));
      const r2 = await handleProxy(env(db), "holderchart", u(`/coingecko/holderchart?address=${OTHER}`), good);
      expect(r2.status).toBe(200);
      expect(good).toHaveBeenCalledTimes(1);
    });
  }

  it("a 403 with error code 10005 is still 'not on plan'", async () => {
    const { db } = makeD1();
    const f = upstream(() => new Response(JSON.stringify({ status: { error_code: 10005 } }), { status: 403 }));
    const r = await handleProxy(env(db), "holders", u(`/coingecko/holders?address=${JUP}`), f);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "not on plan" });
  });
});

describe("finding 8: a STALE answer says when it was read", () => {
  it("carries X-Read-At, the time the saved copy was read, in seconds", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.parse("2026-12-20T12:00:00Z");
    vi.setSystemTime(t0);
    const { db, raw } = makeD1();
    const body = { data: { id: `solana_${JUP}`, attributes: { address: JUP, symbol: "JUP" } } };
    const f = upstream(() => new Response(JSON.stringify(body)));
    const r1 = await handleProxy(env(db), "token", u(`/coingecko/token?address=${JUP}`), f);
    expect(r1.status).toBe(200);
    // Per Codex token r3 (4), every answer says when it was read, a fresh one too; only STALE marks it as old.
    expect(r1.headers.get("x-cache")).toBe("MISS");
    expect(Number(r1.headers.get("x-read-at"))).toBe(Math.floor(t0 / 1000));
    // Two minutes later the copy has expired (60 s) but is within the stale window, and another isolate holds the
    // key's lease, so this one may not call CoinGecko.
    vi.setSystemTime(t0 + 120_000);
    const row = raw.prepare("SELECT key FROM cache WHERE key NOT LIKE 'lease:%' AND body LIKE '%JUP%'").get() as {
      key: string;
    };
    raw
      .prepare("INSERT OR REPLACE INTO cache (key, body, expires_at) VALUES (?, 'another-isolate', ?)")
      .run(`lease:${row.key}`, Math.floor((t0 + 600_000) / 1000));
    const r2 = await handleProxy(env(db), "token", u(`/coingecko/token?address=${JUP}`), f);
    expect(r2.headers.get("x-cache")).toBe("STALE");
    expect(Number(r2.headers.get("x-read-at"))).toBe(Math.floor(t0 / 1000));
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("finding 16: a D1 failure inside the proxy gets the Worker's JSON 500", () => {
  it("answers 500 with a JSON error, not a rejected promise", async () => {
    const db = {
      prepare: () => {
        throw new Error("D1 is down");
      },
      batch: async () => {
        throw new Error("D1 is down");
      },
    } as unknown as D1Database;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await worker.fetch(new Request(`https://x/coingecko/token?address=${JUP}`), env(db));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal error" });
  });
});
