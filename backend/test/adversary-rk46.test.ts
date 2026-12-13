import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => vi.unstubAllGlobals());

// A real fetch refuses a request URL past a sane length (Cloudflare Workers: 16 KB). A /live item is
// collector-shaped with any string id, and the collector copies every seen id into the next page's URL
// (excludeIds[]). Hostile input must cost at most its own item, never the whole response.
describe("rk46: one oversized id in a /live page costs its own item, not the whole run", () => {
  it("a 60 KB id on one of 50 items does not stop the other 49 listings from being stored", async () => {
    const { db } = makeD1();
    const MAX_URL = 16 * 1024;
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: i === 7 ? "x".repeat(60_000) : `id-${i}`, slug: `l-${i}`, type: "bounty", status: "OPEN",
    }));
    expect(JSON.stringify(items).length).toBeLessThan(512 * 1024);
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.length > MAX_URL) throw new TypeError("URL too long");
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") {
        return new Response(url.searchParams.getAll("excludeIds[]").length === 0 ? JSON.stringify(items) : "[]");
      }
      if (url.pathname === "/api/hackathon") return new Response("[]");
      const slug = url.pathname.split("/").pop()!;
      return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "bounty", skills: [{ skills: "Rust", subskills: [] }] }));
    });
    // Changed (disclosed): a run fetches at most 35 details (the stated per-run cap), so a second run
    // fetches the rest; the assertion is unchanged.
    await collectSuperteam({ DB: db } as Env);
    await collectSuperteam({ DB: db } as Env);
    const n = (await db.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>())!.n;
    expect(n).toBeGreaterThanOrEqual(49);
  });
});

describe("rk46 fix: a list call failing after the first page costs only what it would have added", () => {
  const detail = (u: string) => {
    const slug = new URL(u).pathname.split("/").pop()!;
    return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "bounty", skills: [{ skills: "Rust", subskills: [] }] }));
  };
  const page1 = Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}`, slug: `l-${i}`, type: "bounty", status: "OPEN" }));
  const count = async (db: D1Database) => (await db.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>())!.n;
  it("page 2 fails: page 1's listings are stored and the run reports the failure", async () => {
    const { db } = makeD1();
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") {
        if (url.searchParams.getAll("excludeIds[]").length) throw new TypeError("network down");
        return new Response(JSON.stringify(page1));
      }
      if (url.pathname === "/api/hackathon") return new Response("[]");
      return detail(u);
    });
    await expect(collectSuperteam({ DB: db } as Env)).rejects.toThrow(/partly failed \(35 stored\): page 2/);
    expect(await count(db)).toBe(35);
  });
  it("the hackathon list fails: the /live listings are stored and the run reports the failure", async () => {
    const { db } = makeD1();
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") return new Response(JSON.stringify(page1.slice(0, 3)));
      if (url.pathname === "/api/hackathon") return new Response("rate limited", { status: 429 });
      return detail(u);
    });
    await expect(collectSuperteam({ DB: db } as Env)).rejects.toThrow(/partly failed \(3 stored\): hackathons/);
    expect(await count(db)).toBe(3);
  });
  it("the first page fails: the run fails and stores nothing (control)", async () => {
    const { db } = makeD1();
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") throw new TypeError("network down");
      if (url.pathname === "/api/hackathon") return new Response("[]");
      return detail(u);
    });
    await expect(collectSuperteam({ DB: db } as Env)).rejects.toThrow();
    expect(await count(db)).toBe(0);
  });
});
