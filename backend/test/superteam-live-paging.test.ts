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
      if (url.pathname === "/api/hackathon") return new Response("[]");
      const excluded = new Set(url.searchParams.getAll("excludeIds[]"));
      return new Response(JSON.stringify(all.filter((x) => !excluded.has(x.id)).slice(0, Number(url.searchParams.get("take")))));
    });
    await collectSuperteam(env()).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(listCalls.map((u) => u.pathname)).toEqual(["/api/listings/live", "/api/listings/live", "/api/hackathon"]);
    expect(listCalls[2]!.searchParams.get("status")).toBe("open");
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

describe("superteam hackathon tracks (real recorded detail)", () => {
  it("an open hackathon track is stored as an opportunity with listingType hackathon", async () => {
    const { readFileSync } = await import("node:fs");
    // The recorded track itself has ended (deadline 2025-04-15, winners announced) and is skipped, see
    // adversary-r9. Here only those two fields are changed, to check that an open track of this real shape is stored.
    const recorded = JSON.parse(readFileSync(new URL("./fixtures/superteam_hackathon_detail.json", import.meta.url), "utf8"));
    const detail = { ...recorded, deadline: new Date(Date.now() + 7 * 86400_000).toISOString(), isWinnersAnnounced: false };
    const item = { id: "h1", slug: detail.slug, type: "hackathon", status: "OPEN" };
    const inserted: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
      batch: async (st: { sql: string; args: unknown[] }[]) => st.map((x) => { if (x.sql.includes("INTO events")) inserted.push(x.args); return { meta: { changes: 1 } }; }),
    };
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname.includes("/details/")) return new Response(JSON.stringify(detail));
      return new Response(JSON.stringify(url.pathname === "/api/hackathon" ? [item] : []));
    });
    await collectSuperteam({ DB: db as unknown as D1Database } as Env);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]![1]).toBe("opportunity");
    expect(JSON.parse(String(inserted[0]![4])).listingType).toBe("hackathon");
  });
});
