import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => vi.unstubAllGlobals());

// Workers Free allows 50 subrequests per invocation, D1 calls included (the collector's own comment,
// superteam.ts SUBREQUEST_BUDGET). A hackathon list answer within the 512 KB cap can carry thousands of
// listings; every 90 of them cost two more D1 lookups, so the run must bound its work, not exceed 50.
describe("rk45: a large open listing list stays within the 50-subrequest invocation limit", () => {
  it("5000 listings in the hackathon answer cost at most 50 fetches plus D1 calls", async () => {
    const { db } = makeD1();
    let calls = 0;
    const counted = {
      prepare: (sql: string) => {
        const s = db.prepare(sql) as unknown as { bind: (...a: unknown[]) => Record<string, unknown> };
        return { bind: (...a: unknown[]) => {
          const b = s.bind(...a) as { all: () => Promise<unknown>; first: () => Promise<unknown>; run: () => Promise<unknown> };
          return { ...b, all: () => { calls++; return b.all(); }, first: () => { calls++; return b.first(); }, run: () => { calls++; return b.run(); } };
        } };
      },
      batch: (l: unknown[]) => { calls++; return db.batch(l as never); },
    };
    const items = Array.from({ length: 5000 }, (_, i) => ({ slug: `h-${i}`, status: "OPEN" }));
    const body = JSON.stringify(items);
    expect(body.length).toBeLessThan(512 * 1024);
    vi.stubGlobal("fetch", async (u: string) => {
      calls++;
      if (new URL(u).pathname === "/api/hackathon") return new Response(body);
      if (u.includes("/details/")) return new Response("{}", { status: 404 });
      return new Response("[]");
    });
    await collectSuperteam({ DB: counted as unknown as D1Database } as Env).catch(() => undefined);
    expect(calls).toBeLessThanOrEqual(50);
  });
});

describe("rk45 fix: a huge /live page is bounded too", () => {
  it("each of three /live pages answering 5000 items: at most 50 calls, and no page URL carries more than 100 excludeIds", async () => {
    const { db } = makeD1();
    let calls = 0;
    let maxExcluded = 0;
    const counted = {
      prepare: (sql: string) => {
        const s = db.prepare(sql) as unknown as { bind: (...a: unknown[]) => Record<string, unknown> };
        return { bind: (...a: unknown[]) => {
          const b = s.bind(...a) as { all: () => Promise<unknown>; first: () => Promise<unknown>; run: () => Promise<unknown> };
          return { ...b, all: () => { calls++; return b.all(); }, first: () => { calls++; return b.first(); }, run: () => { calls++; return b.run(); } };
        } };
      },
      batch: (l: unknown[]) => { calls++; return db.batch(l as never); },
    };
    let page = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      calls++;
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") {
        maxExcluded = Math.max(maxExcluded, url.searchParams.getAll("excludeIds[]").length);
        const p = page++;
        return new Response(JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ id: `p${p}-${i}`, slug: `l-${p}-${i}`, status: "OPEN" }))));
      }
      if (u.includes("/details/")) return new Response("{}", { status: 404 });
      return new Response("[]");
    });
    await collectSuperteam({ DB: counted as unknown as D1Database } as Env).catch(() => undefined);
    expect(calls).toBeLessThanOrEqual(50);
    expect(maxExcluded).toBeLessThanOrEqual(100);
  });
});
