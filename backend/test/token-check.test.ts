// Token checker routes in the CoinGecko proxy: /coingecko/token, /coingecko/tokeninfo and /coingecko/search.
// They take any token or query, so they have an open key space: a shared upstream budget, a remembered "not found",
// and pruning of old cache rows. Real SQL through the node:sqlite D1 stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildUpstream,
  handleProxy,
  isSolanaAddress,
  OPEN_BUDGET,
  planRestricted,
  searchQuery,
} from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const WSOL = "So11111111111111111111111111111111111111112";
const env = (db: D1Database) =>
  ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const upstream = (answer: (url: string) => Response) => {
  const f = vi.fn(async (url: string | URL | Request) => answer(String(url)));
  return f as typeof f & typeof fetch;
};
const okBody = { data: { id: "solana_x", attributes: { symbol: "X" } } };
const ok = () => upstream(() => new Response(JSON.stringify(okBody)));

// Addresses that pass the check, made from 32 random bytes each.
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
  b58(Uint8Array.from({ length: 32 }, (_, i) => (seed * 31 + i * 7 + 1) % 256));

describe("address and query checks", () => {
  it("takes real mint addresses", () => {
    expect(isSolanaAddress(JUP)).toBe(true);
    expect(isSolanaAddress(WSOL)).toBe(true);
    for (let i = 0; i < 20; i++) expect(isSolanaAddress(addr(i))).toBe(true);
  });

  it("refuses what does not decode to 32 bytes, or is not base58", () => {
    expect(isSolanaAddress(b58(new Uint8Array(31).fill(9)))).toBe(false);
    expect(isSolanaAddress(b58(new Uint8Array(33).fill(9)))).toBe(false);
    expect(isSolanaAddress(JUP.slice(0, -1) + "0")).toBe(false); // 0 is not base58
    expect(isSolanaAddress(JUP.replace("J", "l"))).toBe(false); // nor is l
    expect(isSolanaAddress("")).toBe(false);
    expect(isSolanaAddress(JUP + "x")).toBe(false);
  });

  it("normalises names and symbols, keeps an address as typed", () => {
    expect(searchQuery("  BONK  ")).toBe("bonk");
    expect(searchQuery("$WIF")).toBe("wif");
    expect(searchQuery("dog   wif hat")).toBe("dog wif hat");
    expect(searchQuery(` ${JUP} `)).toBe(JUP);
  });

  // Changed with adversary r11: the spec says anything that is not an address is searched as a name, so names with
  // punctuation, emoji or over 32 characters are searched (it used to refuse them). What made the old refusals matter
  // still holds: the query is one encoded value, so it cannot add a parameter or change the path (next test).
  it("refuses only queries too short to search, or made of punctuation alone", () => {
    for (const bad of [
      "",
      " ",
      "a",
      "$",
      "ü",
      "?!",
      "..",
      "\u200b\u200b",
      "\ud800a",
    ]) {
      expect(searchQuery(bad)).toBeNull();
    }
    expect(searchQuery("Pepe's Dog")).toBe("pepe's dog");
    expect(searchQuery("x".repeat(80))).toBe("x".repeat(64));
  });

  it("needs at least 2 letters or numbers, the same rule as the phone (Codex token r2, 10)", () => {
    for (const bad of ["A!", "$W", "x.", "-1-", "ü?"]) {
      expect(searchQuery(bad)).toBeNull();
    }
    expect(searchQuery("AI")).toBe("ai");
    expect(searchQuery("$W1")).toBe("w1");
    expect(searchQuery("üb")).toBe("üb");
  });

  it("sends any name as one encoded query value, never as URL syntax", () => {
    // "<br>", not "<b>": a single letter is refused before any URL is built (Codex token r2, 10).
    for (const name of ["bonk?x=1", "../pools", "bonk&network=eth", "<br>"]) {
      const built = buildUpstream(
        "search",
        new URLSearchParams({ query: name }),
      );
      expect(built.path).toBe("/onchain/search/pools");
      expect(built.params.query).toBe(name);
      expect(built.params.network).toBe("solana");
      expect(Object.keys(built.params).sort()).toEqual([
        "include",
        "network",
        "page",
        "query",
      ]);
    }
  });
});

describe("routes built from validated values only", () => {
  it("token, tokeninfo and search build fixed upstream paths", () => {
    expect(
      buildUpstream("token", new URLSearchParams({ address: JUP })),
    ).toEqual({
      path: `/onchain/networks/solana/tokens/${JUP}`,
      params: { include: "top_pools" },
      ttl: 60,
      open: true,
    });
    expect(
      buildUpstream("tokeninfo", new URLSearchParams({ address: JUP })),
    ).toEqual({
      path: `/onchain/networks/solana/tokens/${JUP}/info`,
      params: {},
      ttl: 900,
      open: true,
    });
    expect(
      buildUpstream("search", new URLSearchParams({ query: "Bonk" })),
    ).toEqual({
      path: "/onchain/search/pools",
      params: {
        query: "bonk",
        network: "solana",
        include: "base_token,quote_token",
        page: "1",
      },
      ttl: 300,
      open: true,
    });
  });

  it("refuses a bad address, unknown or repeated parameters", () => {
    for (const q of [
      `address=${JUP}x`,
      "address=",
      "",
      `address=${JUP}&address=${WSOL}`,
      `address=${JUP}&include=x`,
      `pool=${JUP}`,
    ]) {
      expect(() => buildUpstream("token", new URLSearchParams(q))).toThrow();
      expect(() =>
        buildUpstream("tokeninfo", new URLSearchParams(q)),
      ).toThrow();
    }
    for (const q of [
      "",
      "query=a",
      "query=bonk&network=eth",
      "query=bonk&query=wif",
      "q=bonk",
    ]) {
      expect(() => buildUpstream("search", new URLSearchParams(q))).toThrow();
    }
  });

  it("answers 400 to a bad request without calling CoinGecko", async () => {
    const { db } = makeD1();
    const f = ok();
    expect(
      (
        await handleProxy(
          env(db),
          "token",
          u("/coingecko/token?address=nope"),
          f,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await handleProxy(
          env(db),
          "search",
          u("/coingecko/search?query=%3F%21"),
          f,
        )
      ).status,
    ).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("open routes through the proxy", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T12:00:05Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("a token answer is cached: the second ask makes no call", async () => {
    const { db } = makeD1();
    const f = ok();
    const a = await handleProxy(
      env(db),
      "token",
      u(`/coingecko/token?address=${JUP}`),
      f,
    );
    const b = await handleProxy(
      env(db),
      "token",
      u(`/coingecko/token?address=${JUP}`),
      f,
    );
    expect(a.status).toBe(200);
    expect(await b.json()).toEqual(okBody);
    expect(b.headers.get("x-cache")).toBe("HIT");
    expect(f).toHaveBeenCalledTimes(1);
    expect(String(f.mock.calls[0]![0])).toBe(
      `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${JUP}?include=top_pools`,
    );
  });

  it("a token CoinGecko does not know is a 404, remembered for five minutes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeD1();
    const f = upstream(
      () =>
        new Response(
          JSON.stringify({ errors: [{ status: "404", title: "Not Found" }] }),
          { status: 404 },
        ),
    );
    const a = await handleProxy(
      env(db),
      "tokeninfo",
      u(`/coingecko/tokeninfo?address=${WSOL}`),
      f,
    );
    expect(a.status).toBe(404);
    expect(await a.json()).toEqual({ error: "token not found" });
    vi.setSystemTime(new Date("2026-12-18T12:04:00Z"));
    expect(
      (
        await handleProxy(
          env(db),
          "tokeninfo",
          u(`/coingecko/tokeninfo?address=${WSOL}`),
          f,
        )
      ).status,
    ).toBe(404);
    expect(f).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-18T12:06:00Z"));
    await handleProxy(
      env(db),
      "tokeninfo",
      u(`/coingecko/tokeninfo?address=${WSOL}`),
      f,
    );
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("an upstream failure is still a 502, not a not-found", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeD1();
    const f = upstream(() => new Response("oops", { status: 500 }));
    expect(
      (
        await handleProxy(
          env(db),
          "token",
          u(`/coingecko/token?address=${JUP}`),
          f,
        )
      ).status,
    ).toBe(502);
  });

  it("new keys past the per-minute budget get 429 without a call; cached keys still answer", async () => {
    const { db } = makeD1();
    const f = ok();
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) {
      expect(
        (
          await handleProxy(
            env(db),
            "token",
            u(`/coingecko/token?address=${addr(i)}`),
            f,
          )
        ).status,
      ).toBe(200);
    }
    const over = await handleProxy(
      env(db),
      "token",
      u(`/coingecko/token?address=${addr(99)}`),
      f,
    );
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "busy" });
    expect(over.headers.get("retry-after")).toBe("30");
    expect(
      (
        await handleProxy(
          env(db),
          "search",
          u("/coingecko/search?query=bonk"),
          f,
        )
      ).status,
    ).toBe(429);
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);
    // Already cached: answered with no call and no budget.
    expect(
      (
        await handleProxy(
          env(db),
          "token",
          u(`/coingecko/token?address=${addr(0)}`),
          f,
        )
      ).status,
    ).toBe(200);
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);
    // The budget is back once no 60 seconds hold 30 calls: the minute after next (the minute before counts too,
    // adversary r2), once the 429's short memory and the lease have run out.
    vi.setSystemTime(new Date("2026-12-18T12:02:05Z"));
    expect(
      (
        await handleProxy(
          env(db),
          "token",
          u(`/coingecko/token?address=${addr(99)}`),
          f,
        )
      ).status,
    ).toBe(200);
  });

  it("the budget is shared by every isolate", async () => {
    const { db } = makeD1();
    const f = ok();
    const isolates = [] as (typeof import("../src/proxy"))[];
    for (let i = 0; i < 4; i++) {
      vi.resetModules();
      isolates.push(await import("../src/proxy"));
    }
    const rs = await Promise.all(
      Array.from({ length: OPEN_BUDGET.perMinute + 4 }, (_, i) =>
        isolates[i % 4]!.handleProxy(
          env(db),
          "token",
          u(`/coingecko/token?address=${addr(i)}`),
          f,
        ),
      ),
    );
    expect(rs.filter((r) => r.status === 200)).toHaveLength(
      OPEN_BUDGET.perMinute,
    );
    expect(rs.filter((r) => r.status === 429)).toHaveLength(4);
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);
  });

  it("the per-day budget holds across minutes", async () => {
    const { db, raw } = makeD1();
    const slot = Math.floor(Date.now() / 1000 / 86400);
    raw
      .prepare("INSERT INTO cache (key, body, expires_at) VALUES (?, ?, ?)")
      .run(
        `budget:86400:${slot}`,
        String(OPEN_BUDGET.perDay),
        (slot + 2) * 86400,
      );
    const f = ok();
    expect(
      (
        await handleProxy(
          env(db),
          "token",
          u(`/coingecko/token?address=${JUP}`),
          f,
        )
      ).status,
    ).toBe(429);
    expect(f).not.toHaveBeenCalled();
  });

  it("the fixed routes never touch the budget", async () => {
    const { db, raw } = makeD1();
    const slot = Math.floor(Date.now() / 1000 / 60);
    raw
      .prepare("INSERT INTO cache (key, body, expires_at) VALUES (?, ?, ?)")
      .run(`budget:60:${slot}`, String(OPEN_BUDGET.perMinute), (slot + 2) * 60);
    const f = upstream(
      () =>
        new Response(JSON.stringify({ bonk: { usd: 1, last_updated_at: 1 } })),
    );
    expect(
      (await handleProxy(env(db), "price", u("/coingecko/price?ids=bonk"), f))
        .status,
    ).toBe(200);
  });

  it("an open-route call prunes rows that ran out over an hour ago, and keeps the rest", async () => {
    const { db, raw } = makeD1();
    const now = Math.floor(Date.now() / 1000);
    const put = raw.prepare(
      "INSERT INTO cache (key, body, expires_at) VALUES (?, ?, ?)",
    );
    for (let i = 0; i < 10; i++) put.run(`/old/${i}`, "{}", now - 3601 - i);
    put.run("/recent", "{}", now - 100);
    await handleProxy(
      env(db),
      "token",
      u(`/coingecko/token?address=${JUP}`),
      ok(),
    );
    const keys = (
      raw.prepare("SELECT key FROM cache").all() as { key: string }[]
    ).map((r) => r.key);
    expect(keys.filter((k) => k.startsWith("/old/"))).toHaveLength(0);
    expect(keys).toContain("/recent");
  });
});

describe("token analytics routes: chart, holders, holderchart", () => {
  it("build fixed upstream paths from validated addresses", () => {
    expect(
      buildUpstream("chart", new URLSearchParams({ pool: WSOL, token: JUP })),
    ).toEqual({
      path: `/onchain/networks/solana/pools/${WSOL}/ohlcv/hour`,
      params: {
        aggregate: "4",
        // 43 per Codex token r3 (4): 42 closed candles and the open one, which the app leaves out.
        limit: "43",
        currency: "usd",
        token: JUP,
        include_empty_intervals: "true",
      },
      ttl: 900,
      open: true,
    });
    expect(
      buildUpstream("holders", new URLSearchParams({ address: JUP })),
    ).toEqual({
      path: `/onchain/networks/solana/tokens/${JUP}/top_holders`,
      params: { holders: "10" },
      ttl: 900,
      open: true,
      plan: true,
    });
    expect(
      buildUpstream("holderchart", new URLSearchParams({ address: JUP })),
    ).toEqual({
      path: `/onchain/networks/solana/tokens/${JUP}/holders_chart`,
      params: { days: "30" },
      ttl: 3600,
      open: true,
      plan: true,
    });
  });

  it("refuse a bad address, a missing one, or any other parameter", () => {
    for (const q of [
      `pool=${WSOL}`,
      `token=${JUP}`,
      `pool=${WSOL}x&token=${JUP}`,
      `pool=${WSOL}&token=../x`,
      `pool=${WSOL}&token=${JUP}&limit=1000`,
      `pool=${WSOL}&token=${JUP}&pool=${JUP}`,
    ]) {
      expect(() => buildUpstream("chart", new URLSearchParams(q))).toThrow();
    }
    for (const route of ["holders", "holderchart"]) {
      for (const q of [
        "",
        `address=${JUP}x`,
        `address=${JUP}&holders=max`,
        `address=${JUP}&days=max`,
      ]) {
        expect(() => buildUpstream(route, new URLSearchParams(q))).toThrow();
      }
    }
  });

  it("a route the plan does not include answers 403, remembered for an hour, and costs no more calls", async () => {
    const { db } = makeD1();
    const f = upstream(
      () =>
        new Response(JSON.stringify({ status: { error_code: 10005 } }), {
          status: 401,
        }),
    );
    const r1 = await handleProxy(
      env(db),
      "holders",
      u(`/coingecko/holders?address=${JUP}`),
      f,
    );
    expect(r1.status).toBe(403);
    expect(await r1.json()).toEqual({ error: "not on plan" });
    expect(r1.headers.get("cache-control")).toBe("no-store");
    const r2 = await handleProxy(
      env(db),
      "holders",
      u(`/coingecko/holders?address=${JUP}`),
      f,
    );
    expect(r2.status).toBe(403);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(await r2.text())).not.toContain("SENTINEL_KEY_123");
  });

  it("a 401 on a route every plan has is a failure, not 'not on plan'", async () => {
    const { db } = makeD1();
    const f = upstream(() => new Response("{}", { status: 401 }));
    const r = await handleProxy(
      env(db),
      "chart",
      u(`/coingecko/chart?pool=${WSOL}&token=${JUP}`),
      f,
    );
    expect(r.status).toBe(502);
  });

  it("each route draws on the shared budget", async () => {
    const { db } = makeD1();
    const f = ok();
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) {
      const route = ["chart", "holders", "holderchart"][i % 3]!;
      const q =
        route === "chart"
          ? `pool=${addr(i)}&token=${JUP}`
          : `address=${addr(i)}`;
      expect(
        (await handleProxy(env(db), route, u(`/coingecko/${route}?${q}`), f))
          .status,
      ).toBe(200);
    }
    expect(
      (
        await handleProxy(
          env(db),
          "holders",
          u(`/coingecko/holders?address=${addr(999)}`),
          f,
        )
      ).status,
    ).toBe(429);
    expect(f).toHaveBeenCalledTimes(OPEN_BUDGET.perMinute);
  });

  it("the upstream URL carries the validated values and the key only in its header", async () => {
    const { db } = makeD1();
    const seen: string[] = [];
    const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seen.push(String(url));
      expect(new Headers(init?.headers).get("x-cg-pro-api-key")).toBe(
        "SENTINEL_KEY_123",
      );
      return new Response(JSON.stringify(okBody));
    }) as unknown as typeof fetch;
    await handleProxy(
      env(db),
      "chart",
      u(`/coingecko/chart?pool=${WSOL}&token=${JUP}`),
      f,
    );
    const url = new URL(seen[0]!);
    expect(url.pathname).toBe(
      `/api/v3/onchain/networks/solana/pools/${WSOL}/ohlcv/hour`,
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      aggregate: "4",
      // 43 per Codex token r3 (4): 42 closed candles and the open one, which the app leaves out.
      limit: "43",
      currency: "usd",
      token: JUP,
      include_empty_intervals: "true",
    });
    expect(seen[0]).not.toContain("SENTINEL_KEY_123");
  });
});

describe("planRestricted reads every shape CoinGecko uses for its plan error (adversary r31)", () => {
  it("finds 10005 at the top level, under status, and under error.status", () => {
    expect(planRestricted(JSON.stringify({ error_code: 10005 }))).toBe(true);
    expect(planRestricted(JSON.stringify({ status: { error_code: 10005 } }))).toBe(true);
    expect(planRestricted(JSON.stringify({ error: { status: { error_code: 10005 } } }))).toBe(true);
  });
  it("any other code, or no JSON, is not a plan refusal", () => {
    expect(planRestricted(JSON.stringify({ error: { status: { error_code: 10002 } } }))).toBe(false);
    expect(planRestricted("not json")).toBe(false);
    expect(planRestricted(undefined)).toBe(false);
  });
});
