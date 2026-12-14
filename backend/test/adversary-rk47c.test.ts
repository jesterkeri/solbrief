import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => vi.unstubAllGlobals());

// Stated rule (rk45): "at most 50 hackathons per run ... items past those bounds wait for a later run."
// The hackathon endpoint has no paging, so a later run only gets them if the 50 taken are not the same
// 50 every time. Listings already stored must not use up the bound, or a new hackathon never arrives.
describe("rk47c: a hackathon past the per-run bound waits for a later run, it is not starved", () => {
  it("55 open hackathons: after enough runs every one of them is stored", async () => {
    const { db } = makeD1();
    const hacks = Array.from({ length: 55 }, (_, i) => ({ id: `h-${i}`, slug: `hack-${i}`, type: "hackathon", status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") return new Response("[]");
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify(hacks));
      const slug = url.pathname.split("/").pop()!;
      return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "hackathon", skills: [{ skills: "Rust", subskills: [] }] }));
    });
    for (let run = 0; run < 6; run++) await collectSuperteam({ DB: db } as Env);
    const n = (await db.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>())!.n;
    expect(n).toBe(55);
  });
});

describe("rk47c fix: junk at the front of the hackathon list takes no place", () => {
  it("600 closed, invalid or repeated entries ahead of 5 open hackathons: all 5 are stored in one run, within 50 calls", async () => {
    const { db } = makeD1();
    let calls = 0;
    const counted = {
      prepare: (sql: string) => {
        const st = db.prepare(sql) as unknown as { bind: (...a: unknown[]) => Record<string, unknown> };
        return { bind: (...a: unknown[]) => {
          const b = st.bind(...a) as { all: () => Promise<unknown>; first: () => Promise<unknown>; run: () => Promise<unknown> };
          return { ...b, all: () => { calls++; return b.all(); }, first: () => { calls++; return b.first(); }, run: () => { calls++; return b.run(); } };
        } };
      },
      batch: (l: unknown[]) => { calls++; return db.batch(l as never); },
    };
    const junk = Array.from({ length: 600 }, (_, i) => (i % 3 === 0 ? { slug: `c-${i}`, status: "CLOSED" } : i % 3 === 1 ? { slug: "bad slug!", status: "OPEN" } : { slug: "dup", status: "OPEN" }));
    const real = Array.from({ length: 5 }, (_, i) => ({ slug: `real-${i}`, status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      calls++;
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify([...junk, ...real]));
      if (url.pathname === "/api/listings/live") return new Response("[]");
      const slug = url.pathname.split("/").pop()!;
      return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "hackathon", skills: [{ skills: "Rust", subskills: [] }] }));
    });
    await collectSuperteam({ DB: counted as unknown as D1Database } as Env);
    const slugs = (await db.prepare("SELECT json_extract(subject, '$.listingSlug') AS s FROM events").all<{ s: string }>()).results.map((r) => r.s);
    for (const r of real) expect(slugs).toContain(r.slug);
    expect(calls).toBeLessThanOrEqual(50);
  });
});
