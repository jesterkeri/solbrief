import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import { parsePriceMoves } from "../src/collectors/prices";
import { STARTER_TOKENS } from "../src/config";
import { runCollector } from "../src/runner";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

function stEnv() {
  const runs: unknown[][] = [];
  const db = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({
      sql, args,
      all: async () => ({ results: [] }),
      run: async () => { if (sql.includes("collector_runs")) runs.push(args); return {}; },
    }) }),
    batch: async (s: unknown[]) => s.map(() => ({ meta: { changes: 1 } })),
  };
  return { env: { DB: db as unknown as D1Database } as Env, runs };
}

const open = ["alpha-one", "beta-two", "gamma-three"].map((slug, i) => ({ id: `id-${i}`, slug, type: "bounty", status: "OPEN" }));

describe("adversary r5: superteam total failure is reported as success", () => {
  it("every detail call failing is an error run (ok=0), like liquidity's 'all pools failed'", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/") ? new Response("nope", { status: 500 }) : new Response(JSON.stringify(open)));
    const { env, runs } = stEnv();
    await runCollector(env, "superteam", () => collectSuperteam(env));
    // collector_runs args: (name, ran_at, ok, inserted, error)
    expect(runs[0]![2]).toBe(0);
  });
  it("a non-empty live list where no item is usable (shape change) is an error run, not 'inserted=0 ok'", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(open.map(({ status, ...x }) => x))));
    const { env, runs } = stEnv();
    await runCollector(env, "superteam", () => collectSuperteam(env));
    expect(runs[0]![2]).toBe(0);
  });
});

describe("adversary r5: impossible prices are stored as real values", () => {
  it("a zero or negative priceUsd, or a 24h change below -100%, is not stored", async () => {
    const t = STARTER_TOKENS[0]!;
    const ev = await parsePriceMoves({ [t.coingeckoId]: { usd: -5, usd_24h_change: -250 } }, new Date());
    expect(ev).toEqual([]);
  });
});
