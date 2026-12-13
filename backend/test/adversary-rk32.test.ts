import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import type { Env } from "../src/types";

// Adversary pass rk32. A stateful fake of the two D1 tables collectNpm touches: `packages` (the last
// major seen per package) and `events`. The fake is built here; nothing is recorded from a real database.
function statefulEnv(failFirstEventInsert: boolean) {
  const packages = new Map<string, number>();
  const events: unknown[][] = [];
  let failed = !failFirstEventInsert;
  const db = {
    prepare: (sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () => (sql.startsWith("SELECT major") && packages.has(args[0] as string) ? { major: packages.get(args[0] as string) } : null),
        run: async () => { if (sql.includes("INTO packages")) packages.set(args[0] as string, args[2] as number); return {}; },
        all: async () => ({ results: [] }),
        _sql: sql, _args: args,
      }),
    }),
    batch: async (st: { _sql: string; _args: unknown[] }[]) => {
      if (!failed && st.some((x) => x._sql.includes("INSERT OR IGNORE INTO events"))) { failed = true; throw new Error("D1 unavailable"); }
      return st.map((x) => { if (x._sql.includes("INSERT OR IGNORE INTO events")) events.push(x._args); return { meta: { changes: 1 } }; });
    },
  };
  return { env: { DB: db } as unknown as Env, events, packages };
}

function stubNpm(version: string) {
  vi.stubGlobal("fetch", async (u: string) => u.includes("/-/v1/search")
    ? new Response(JSON.stringify({ objects: [{ package: { name: decodeURIComponent(new URL(u).searchParams.get("text")!), version, date: new Date(Date.now() - 3_600_000).toISOString() } }] }))
    : new Response(JSON.stringify({ version })));
}

describe("adversary rk32", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("D1: a new major is not lost when the events insert fails and the next run retries", async () => {
    const { env, events, packages } = statefulEnv(true);
    for (const p of ["@solana/kit", "@solana/web3.js", "@coral-xyz/anchor", "@solana-mobile/mobile-wallet-adapter-protocol", "@solana/spl-token"]) packages.set(p, 8);
    stubNpm("9.0.0");
    await expect(collectNpm(env)).rejects.toThrow(); // run 1: the packages rows are written, then the events insert fails
    vi.spyOn(console, "error").mockImplementation(() => {});
    await collectNpm(env).catch(() => {}); // run 2: the registry still says 9.0.0
    expect(events.length).toBeGreaterThan(0); // the major 9 event must exist after the retry
  });
});
