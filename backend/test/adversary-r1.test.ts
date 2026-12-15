import { afterEach, describe, expect, it, vi } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { collectSuperteam } from "../src/collectors/superteam";
import { STARTER_TOKENS } from "../src/config";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());
const tok = STARTER_TOKENS[0]!;
const SIG = "5KKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKKK";

const liq = (attrs: Record<string, unknown>) =>
  ({ data: [{ attributes: { kind: "remove", tx_hash: "abc", block_timestamp: "2026-10-16T10:53:26Z", ...attrs } }] });

describe("adversary: liquidity values are real or absent", () => {
  it("null/empty volume_in_usd must not be stored as amountUsd 0", async () => {
    // Changed after adversary rk29: tx_hash "abc" stopped being a valid signature, so every case parsed
    // to nothing and the loop asserted nothing. A valid signature now, a control that it parses, and the
    // claim checked directly: no event, never one with amountUsd 0.
    expect(await parseLiquidity(liq({ volume_in_usd: "5", tx_hash: SIG }), tok)).toHaveLength(1);
    for (const v of [null, "", undefined]) {
      const ev = await parseLiquidity(liq({ volume_in_usd: v, tx_hash: SIG }), tok);
      expect(ev, `volume_in_usd=${String(v)}`).toEqual([]);
    }
  });
  it("tx_hash with URL metacharacters must not be spliced into the solscan url", async () => {
    // Changed after adversary rk29: asserts the hash is refused (the loop could pass with no event).
    expect(await parseLiquidity(liq({ volume_in_usd: "5", tx_hash: "x/../../evil?a=b#" }), tok)).toEqual([]);
    const [ok] = await parseLiquidity(liq({ volume_in_usd: "5", tx_hash: SIG }), tok);
    expect(ok!.evidence.url).toBe(`https://solscan.io/tx/${SIG}`);
  });
});

describe("adversary: proxy cannot be used to burn the CoinGecko plan", () => {
  const mkEnv = (): Env => {
    const rows = new Map<string, { body: string; exp: number }>();
    const db = { prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({
      first: async () => { const r = rows.get(a[0] as string); return sql.startsWith("SELECT") && r && r.exp > (a[1] as number) ? { body: r.body } : null; },
      run: async () => { rows.set(a[0] as string, { body: a[1] as string, exp: a[2] as number }); return { meta: { changes: 1 } }; } }) }) };
    return { DB: db as unknown as D1Database, COINGECKO_API_KEY: "SENTINEL_KEY_123" };
  };
  it("a failing upstream (429) is not re-called on every client request", async () => {
    let n = 0;
    const f = (async () => { n++; return new Response("{}", { status: 429 }); }) as unknown as typeof fetch;
    const env = mkEnv();
    const url = new URL(`http://x/coingecko/pool?pool=${tok.pool}`);
    for (let i = 0; i < 20; i++) await handleProxy(env, "pool", url, f);
    expect(n).toBeLessThan(5);
  });
  it("one client cannot mint many distinct upstream calls by varying ohlcv limit", async () => {
    let n = 0;
    const f = (async () => { n++; return new Response('{"data":1}'); }) as unknown as typeof fetch;
    const env = mkEnv();
    for (let limit = 1; limit <= 200; limit++)
      await handleProxy(env, "ohlcv", new URL(`http://x/coingecko/ohlcv?pool=${tok.pool}&limit=${limit}`), f);
    expect(n).toBeLessThan(20);
  });
});

describe("adversary: superteam collector survives one bad listing", () => {
  const listing = (slug: string, deadline: unknown) => ({ slug, type: "bounty", status: "OPEN", deadline });
  function env(known: boolean) {
    const calls: { sql: string; args: unknown[] }[] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...args: unknown[]) => { calls.push({ sql, args }); return {
        // Changed (disclosed, adversary rk47c): a lookup now binds every id as one JSON list; the stub
        // unpacks it, so "known" still means every looked-up id is stored. Assertions unchanged.
        all: async () => ({ results: known ? (typeof args[0] === "string" && args[0].startsWith("[") ? (JSON.parse(args[0]) as unknown[]) : args).map((id) => ({ id })) : [] }), sql, args }; } }),
      batch: async (s: unknown[]) => s.map(() => ({ meta: { changes: 1 } })),
    };
    return { e: { DB: db as unknown as D1Database } as Env, calls };
  }
  it("a known listing with an unparseable deadline does not abort the run", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify([listing("ok-one", "2026-12-20T00:00:00.000Z"), listing("bad-one", "not-a-date")])));
    await expect(collectSuperteam(env(true).e)).resolves.toBeTypeOf("number");
  });
  it("id lookup stays within D1's 100 bound-parameter limit", async () => {
    const many = Array.from({ length: 150 }, (_, i) => listing(`slug-${i}`, null));
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/") ? new Response("{}", { status: 404 }) : new Response(JSON.stringify(many)));
    const { e, calls } = env(false);
    await collectSuperteam(e).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    for (const c of calls) expect(c.args.length).toBeLessThanOrEqual(100);
  });
  it("private listings must not permanently consume the 20 detail slots", async () => {
    const list = [...Array.from({ length: 20 }, (_, i) => listing(`priv-${i}`, null)), listing("public-new", null)];
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      if (!u.includes("/details/")) return new Response(JSON.stringify(list));
      seen.push(u.split("/").pop()!);
      return new Response(JSON.stringify({ slug: u.split("/").pop(), isPrivate: u.includes("priv-") }));
    });
    const { e } = env(false);
    await collectSuperteam(e).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(seen).toContain("public-new");
  });
});
