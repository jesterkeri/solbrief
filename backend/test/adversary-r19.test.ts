import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

function env() {
  const db = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
    batch: async (s: unknown[]) => s.map(() => ({ meta: { changes: 1 } })),
  };
  return { DB: db as unknown as D1Database } as Env;
}

// Workers Free: 10 ms CPU per invocation. A hostile or broken Superteam list page may be up to the
// 512 KB the code allows. The collector must not spend more than the budget on it.
describe("adversary r19: Superteam list pages stay inside the CPU budget", () => {
  it("A1 two list pages of ~30k id-only rows (excludeIds dedupe) cost under 10 ms CPU", async () => {
    const mk = (prefix: string) => JSON.stringify(Array.from({ length: 30000 }, (_, i) => ({ id: `${prefix}${i}` })));
    const p1 = mk("a"), p2 = mk("b");
    expect(p1.length).toBeLessThan(512 * 1024);
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response("[]");
      return new Response(url.searchParams.has("excludeIds[]") ? p2 : p1);
    });
    const t0 = process.threadCpuUsage();
    await collectSuperteam(env()).catch(() => undefined);
    const d = process.threadCpuUsage(t0);
    const ms = (d.user + d.system) / 1000;
    console.log("cpu ms", ms);
    expect(ms).toBeLessThan(10);
  });
});
