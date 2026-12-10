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

describe("superteam live listings paging", () => {
  it("asks /live for open bounties+projects and pages with excludeIds[] until a short page", async () => {
    const all = Array.from({ length: 60 }, (_, i) => ({ id: `id-${i}`, slug: `listing-${i}`, type: i % 2 ? "project" : "bounty", status: "OPEN" }));
    const listCalls: URL[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname.includes("/details/")) return new Response("{}", { status: 404 });
      listCalls.push(url);
      const excluded = new Set(url.searchParams.getAll("excludeIds[]"));
      return new Response(JSON.stringify(all.filter((x) => !excluded.has(x.id)).slice(0, Number(url.searchParams.get("take")))));
    });
    await collectSuperteam(env()).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(listCalls.map((u) => u.pathname)).toEqual(["/api/listings/live", "/api/listings/live"]);
    expect(listCalls[0]!.searchParams.get("type")).toBeNull();
    expect(listCalls[0]!.searchParams.get("take")).toBe("50");
    expect(new Date(listCalls[0]!.searchParams.get("deadline")!).getTime()).not.toBeNaN();
    expect(listCalls[1]!.searchParams.getAll("excludeIds[]")).toHaveLength(50);
  });
  it("stops after 3 pages even if upstream ignores excludeIds[]", async () => {
    const page = Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}`, slug: `s-${i}`, type: "bounty", status: "OPEN" }));
    let calls = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) return new Response("{}", { status: 404 });
      calls++;
      return new Response(JSON.stringify(page));
    });
    await collectSuperteam(env()).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(calls).toBeLessThanOrEqual(3);
  });
});
