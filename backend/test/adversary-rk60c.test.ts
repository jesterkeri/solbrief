import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// Adversary pass rk60c. Spec (brief): hostile but collector-shaped input "must cost at most its own item, never
// ... other items never being processed over later runs"; rk45: "every listing within those bounds is stored
// over later runs"; rk46: only ids matching [A-Za-z0-9_-]{1,64} go into excludeIds[]. excludeIds[] is the only
// pagination of /live (no skip or cursor; superteam.ts header). Upstream model: a list of 120 open listings in
// a fixed order; /live answers the first `take` of those whose id is not in excludeIds[]. The first 50 listings
// carry an id of 65 characters (one past the sane shape), the other 70 a normal 36-character id. The 50 hostile
// items cost only themselves if the run can still reach the listings behind them.
describe("rk60c listings behind a full page of unusable ids", () => {
  it("every one of 120 listings is stored within 10 hourly runs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const items = Array.from({ length: 120 }, (_, i) => ({
      id: i < 50 ? `${"a".repeat(60)}${String(i).padStart(5, "0")}` : `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
      slug: `l-${i}`, status: "OPEN",
    }));
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") {
        const ex = new Set(url.searchParams.getAll("excludeIds[]"));
        const take = Number(url.searchParams.get("take"));
        return new Response(JSON.stringify(items.filter((x) => !ex.has(x.id)).slice(0, take)));
      }
      if (url.pathname === "/api/hackathon") return new Response("[]");
      const slug = url.pathname.split("/").pop();
      return new Response(JSON.stringify({ slug, status: "OPEN", title: `T ${slug}`, type: "bounty", skills: [{ skills: "Rust" }] }));
    });
    for (let run = 0; run < 10; run++) {
      await collectSuperteam(env).catch(() => undefined);
      vi.setSystemTime(Date.now() + 3_600_000);
    }
    const stored = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'opportunity'").get() as { n: number }).n;
    expect(stored).toBe(120);
  });
});

// Added with the fix: the longest excludable ids, a full 100 of them on page 3, still give a URL a Workers
// fetch accepts (16 KB, adversary rk46), for ASCII and for ids that encode to 3 bytes per character.
describe("rk60c the longest excluded ids keep the page URL fetchable", () => {
  for (const [name, unit] of [["ascii", "a"], ["percent-encoded", "€"]] as const) {
    it(`${name}: page 3 with 100 of the longest excludable ids stays under 16 KB, and every listing is stored`, async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
      vi.spyOn(console, "error").mockImplementation(() => {});
      const { db, raw } = makeD1();
      const env = { DB: db } as unknown as Env;
      const enc = (s: string) => new URLSearchParams({ v: s }).toString().length - 2;
      const one = enc(unit);
      const items = Array.from({ length: 120 }, (_, i) => {
        const tail = String(i).padStart(3, "0");
        return { id: unit.repeat(Math.floor((128 - 3) / one)) + tail, slug: `l-${i}`, status: "OPEN" };
      });
      expect(items.every((x) => enc(x.id) <= 128 && enc(x.id) > 110)).toBe(true);
      let longest = 0;
      vi.stubGlobal("fetch", async (u: string) => {
        longest = Math.max(longest, u.length);
        if (u.length > 16 * 1024) throw new TypeError("URL too long");
        const url = new URL(u);
        if (url.pathname === "/api/listings/live") {
          const ex = new Set(url.searchParams.getAll("excludeIds[]"));
          return new Response(JSON.stringify(items.filter((x) => !ex.has(x.id)).slice(0, Number(url.searchParams.get("take")))));
        }
        if (url.pathname === "/api/hackathon") return new Response("[]");
        const slug = url.pathname.split("/").pop();
        return new Response(JSON.stringify({ slug, status: "OPEN", title: `T ${slug}`, type: "bounty", skills: [{ skills: "Rust" }] }));
      });
      for (let run = 0; run < 6; run++) {
        await collectSuperteam(env).catch(() => undefined);
        vi.setSystemTime(Date.now() + 3_600_000);
      }
      expect(longest).toBeGreaterThan(12 * 1024);
      expect(longest).toBeLessThanOrEqual(16 * 1024);
      expect((raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'opportunity'").get() as { n: number }).n).toBe(120);
    });
  }
});
