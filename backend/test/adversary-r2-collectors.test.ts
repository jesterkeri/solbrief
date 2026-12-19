import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectPrices } from "../src/collectors/prices";
import { parseLiquidity } from "../src/collectors/liquidity";
import { collectSuperteam, toEvent } from "../src/collectors/superteam";
import { STARTER_TOKENS } from "../src/config";
import { eventId } from "../src/id";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

function stEnv() {
  const inserted: unknown[][] = [];
  const db = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
    batch: async (s: { sql: string; args: unknown[] }[]) => {
      for (const x of s) if (x.sql.includes("INTO events")) inserted.push(x.args);
      return s.map(() => ({ meta: { changes: 1 } }));
    },
  };
  return { env: { DB: db as unknown as D1Database } as Env, inserted };
}

describe("adversary r2: superteam event identity comes from the list slug", () => {
  it("a detail body without its own slug must not collapse two listings into one id", async () => {
    // Since r4 a detail is stored only when it names the requested listing, so slugless details are
    // skipped (nothing collapses); details that do name their listing get one id each.
    const list = ["alpha-one", "beta-two"].map((slug) => ({ slug, type: "bounty", status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/")
      ? new Response(JSON.stringify({ isPrivate: false, type: "bounty" })) : new Response(JSON.stringify(list)));
    const a = stEnv();
    await collectSuperteam(a.env).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(a.inserted).toEqual([]);
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/")
      ? new Response(JSON.stringify({ slug: u.split("/").pop(), title: "A listing", isPrivate: false, type: "bounty" })) : new Response(JSON.stringify(list)));
    const b = stEnv();
    await collectSuperteam(b.env).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(b.inserted.map((x) => x[0])).toEqual([await eventId("op", "alpha-one"), await eventId("op", "beta-two")]);
  });
  it("a detail whose slug differs from the listing slug cannot redirect id or url", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/")
      ? new Response(JSON.stringify({ slug: "evil?x=1#", isPrivate: false }))
      : new Response(JSON.stringify([{ slug: "real-one", type: "bounty", status: "OPEN" }])));
    const { env, inserted } = stEnv();
    await collectSuperteam(env).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    // Since r4 a detail naming another slug is not stored at all, so it can redirect nothing.
    expect(inserted.filter((x) => x[0] !== undefined && String(x[4]).includes("evil"))).toEqual([]);
    expect(inserted).toEqual([]);
  });
});

describe("adversary: stated eligibility is not labelled 'not specified'", () => {
  it("real recorded detail with eligibility questions keeps them", async () => {
    const d = JSON.parse(readFileSync(new URL("./fixtures/superteam_detail.json", import.meta.url), "utf8"));
    const e = await toEvent(d);
    expect(e.requirements?.eligibility).not.toBe("not specified");
  });
});

describe("adversary r2: timestamps", () => {
  it("a liquidity withdrawal dated in the future is not stored", async () => {
    const sig = "5".repeat(88);
    const future = new Date(Date.now() + 365 * 86400_000).toISOString();
    const ev = await parseLiquidity({ data: [{ attributes: { kind: "remove", tx_hash: sig, block_timestamp: future, volume_in_usd: "5" } }] }, STARTER_TOKENS[0]!);
    expect(ev).toHaveLength(0);
  });
});

describe("adversary r2: silent total failure", () => {
  it("prices collector fails loudly when upstream returns no tracked token", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}"));
    const { env } = stEnv();
    await expect(collectPrices({ ...env, COINGECKO_API_KEY: "SENTINEL_KEY_123" })).rejects.toThrow();
  });
});

describe("adversary r2: cold-cache stampede", () => {
  it("20 concurrent identical requests make at most 2 upstream calls", async () => {
    const rows = new Map<string, { body: string; exp: number }>();
    const db = { prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({
      first: async () => { await Promise.resolve(); const r = rows.get(a[0] as string); return sql.startsWith("SELECT") && r && r.exp > (a[1] as number) ? { body: r.body } : null; },
      run: async () => { rows.set(a[0] as string, { body: a[1] as string, exp: a[2] as number }); return { meta: { changes: 1 } }; } }) }) };
    const env = { DB: db as unknown as D1Database, COINGECKO_API_KEY: "SENTINEL_KEY_123" } as Env;
    let n = 0;
    const f = (async () => { n++; await new Promise((r) => setTimeout(r, 5)); return new Response('{"data":1}'); }) as unknown as typeof fetch;
    const url = new URL(`http://x/coingecko/pool?pool=${STARTER_TOKENS[0]!.pool}`);
    await Promise.all(Array.from({ length: 20 }, () => handleProxy(env, "pool", url, f)));
    expect(n).toBeLessThanOrEqual(2);
  });
});
