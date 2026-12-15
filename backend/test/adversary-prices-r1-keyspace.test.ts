import { describe, expect, it } from "vitest";
import { PRICE_TOKENS } from "../src/config";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";

// Cost rule: all phones together cause at most about one CoinGecko call a minute. The app always asks for the
// same full list, so a request for any other subset of the ids is either refused or answered from that one
// entry. The route used to have 7 subsets of 3 ids; with 12 ids it has 4095, each its own cache key and its own
// paid upstream call per minute.
describe("the price route's cache key space", () => {
  it("30 different subsets of the ids cause at most one upstream call", async () => {
    const rows = new Map<string, { body: string; exp: number }>();
    const db = { prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({
      first: async () => { const r = rows.get(a[0] as string); return sql.startsWith("SELECT") && r && r.exp > (a[1] as number) ? { body: r.body } : null; },
      run: async () => { rows.set(a[0] as string, { body: a[1] as string, exp: a[2] as number }); return { meta: { changes: 1 } }; } }) }) };
    const env = { DB: db as unknown as D1Database, COINGECKO_API_KEY: "SENTINEL_KEY_123" } as Env;
    let upstream = 0;
    const f = (async () => { upstream++; return new Response("{}"); }) as unknown as typeof fetch;
    const ids = PRICE_TOKENS.map((t) => t.coingeckoId);
    for (let mask = 1; mask <= 30; mask++) {
      const subset = ids.filter((_, i) => (mask >> i) & 1);
      await handleProxy(env, "price", new URL(`http://x/coingecko/price?ids=${subset.join(",")}`), f);
    }
    expect(upstream).toBeLessThanOrEqual(1);
  });
});
