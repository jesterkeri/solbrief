import { describe, expect, it } from "vitest";
import { boundedFetch, UpstreamError } from "../src/http";
import { parseEventsQuery } from "../src/index";
import { buildUpstream, BadRequest, handleProxy } from "../src/proxy";
import { STARTER_TOKENS } from "../src/config";
import type { Env } from "../src/types";

const q = (s: string) => new URLSearchParams(s);
const pool = STARTER_TOKENS[0]!.pool;

// Minimal in-memory stand-in for the two cache queries the proxy runs.
function fakeEnv(key?: string): Env {
  const rows = new Map<string, { body: string; exp: number }>();
  const db = {
    prepare(sql: string) {
      return { bind: (...a: unknown[]) => ({
        first: async () => { const r = rows.get(a[0] as string); return sql.startsWith("SELECT") && r && r.exp > (a[1] as number) ? { body: r.body } : null; },
        run: async () => { rows.set(a[0] as string, { body: a[1] as string, exp: a[2] as number }); return { meta: { changes: 1 } }; },
      }) };
    },
  };
  return { DB: db as unknown as D1Database, COINGECKO_API_KEY: key };
}

describe("proxy allowlist", () => {
  it("rejects unknown routes, params, pools, ids", () => {
    expect(() => buildUpstream("coins", q(""))).toThrow(BadRequest);
    expect(() => buildUpstream("price", q("ids=bitcoin"))).toThrow(BadRequest);
    expect(() => buildUpstream("price", q("ids=bonk&vs_currencies=eur"))).toThrow(BadRequest);
    expect(() => buildUpstream("pool", q("pool=../../key"))).toThrow(BadRequest);
    expect(() => buildUpstream("ohlcv", q(`pool=${pool}&timeframe=second`))).toThrow(BadRequest);
    expect(() => buildUpstream("ohlcv", q(`pool=${pool}&limit=100000`))).toThrow(BadRequest);
    expect(() => buildUpstream("ohlcv", q(`pool=${pool}&pool=${pool}`))).toThrow(BadRequest);
  });
  it("builds fixed upstream paths", () => {
    expect(() => buildUpstream("ohlcv", q(`pool=${pool}&timeframe=hour&aggregate=4&limit=24`))).toThrow(BadRequest);
    expect(buildUpstream("ohlcv", q(`pool=${pool}&timeframe=hour&aggregate=4`))).toMatchObject({
      path: `/onchain/networks/solana/pools/${pool}/ohlcv/hour`, params: { aggregate: "4", limit: "100" } });
    expect(buildUpstream("price", q("ids=bonk,jupiter-exchange-solana")).params.ids).toBe("bonk,jupiter-exchange-solana");
  });
  it("without a key: 502 generic, upstream never called", async () => {
    let called = false;
    const r = await handleProxy(fakeEnv(), "pool", new URL(`http://x/coingecko/pool?pool=${pool}`), (async () => { called = true; return new Response("{}"); }) as typeof fetch);
    expect(r.status).toBe(502);
    expect(called).toBe(false);
    expect(await r.text()).toBe('{"error":"upstream unavailable"}');
  });
  it("with a key: header sent server-side, key never in response, second call cached", async () => {
    const SECRET = "test-secret-value";
    let n = 0, seen: Headers | undefined, seenUrl = "";
    const f = (async (u: string, init: RequestInit) => { n++; seen = new Headers(init.headers); seenUrl = u; return new Response('{"data":1}'); }) as unknown as typeof fetch;
    const env = fakeEnv(SECRET);
    const url = new URL(`http://x/coingecko/pool?pool=${pool}`);
    const a = await handleProxy(env, "pool", url, f);
    const b = await handleProxy(env, "pool", url, f);
    expect(seen?.get("x-cg-pro-api-key")).toBe(SECRET);
    expect(seenUrl.startsWith("https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/")).toBe(true);
    expect(seenUrl).not.toContain(SECRET);
    expect(a.headers.get("x-cache")).toBe("MISS");
    expect(b.headers.get("x-cache")).toBe("HIT");
    expect(n).toBe(1);
    expect(await a.text()).not.toContain(SECRET);
  });
});

describe("boundedFetch", () => {
  it("enforces the byte cap while streaming", async () => {
    const f = (async () => new Response("x".repeat(5000))) as unknown as typeof fetch;
    await expect(boundedFetch("https://e/", { maxBytes: 1000, fetchImpl: f })).rejects.toMatchObject({ kind: "too_large" });
  });
  it("times out and its error carries no URL", async () => {
    const f = ((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("secret-url"), { name: "TimeoutError" }))))) as unknown as typeof fetch;
    const e = await boundedFetch("https://e/?key=abc", { maxBytes: 10, timeoutMs: 20, fetchImpl: f }).catch((x) => x);
    expect(e).toBeInstanceOf(UpstreamError);
    expect(e.kind).toBe("timeout");
    expect(String(e.message)).not.toContain("abc");
  });
  it("non-2xx is an error without body", async () => {
    const f = (async () => new Response("secret body", { status: 429 })) as unknown as typeof fetch;
    const e = await boundedFetch("https://e/", { maxBytes: 100, fetchImpl: f }).catch((x) => x);
    expect(e.status).toBe(429);
    expect(e.message).not.toContain("secret");
  });
});

describe("/events query", () => {
  it("validates and bounds", () => {
    expect(parseEventsQuery(q("since=2026-12-01T00:00:00Z&type=opportunity&limit=10"))).toEqual({ since: "2026-12-01T00:00:00.000Z", type: "opportunity", limit: 10 });
    expect(parseEventsQuery(q(""))).toEqual({ limit: 50 });
    for (const bad of ["type=nope", "since=yesterday", "since=2026-13-45", "limit=101", "limit=0", "limit=abc", "foo=1", "since=2026-12-01'; DROP TABLE events;--"]) {
      expect(parseEventsQuery(q(bad))).toBeNull();
    }
  });
});
