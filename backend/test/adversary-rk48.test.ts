import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass rk48. Spec (brief, "Stated rule (rk45, rk47c)"): "details go to listings not yet stored, at
// most 35 per run, so every listing within those bounds is stored over later runs." Real condition: an
// outside call fails persistently for some listings (the detail endpoint answers 404/500 for 120 slugs of
// the open hackathon list, which holds up to 500). Listings are within the bounds (123 of 500). The cron
// runs hourly ("7 * * * *"); a failed detail is skipped for 3 hours (SKIP_HOURS.failed).
describe("rk48 superteam: persistently failing details starve the listings behind them", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("3 good hackathons listed after 120 whose details always fail are stored within 48 hourly runs", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.parse("2026-12-13T00:00:00Z");
    const { db } = makeD1();
    const bad = Array.from({ length: 120 }, (_, i) => ({ id: `b-${i}`, slug: `bad-${i}`, type: "hackathon", status: "OPEN" }));
    const good = Array.from({ length: 3 }, (_, i) => ({ id: `g-${i}`, slug: `good-${i}`, type: "hackathon", status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") return new Response("[]");
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify([...bad, ...good]));
      const slug = url.pathname.split("/").pop()!;
      if (slug.startsWith("bad-")) return new Response("boom", { status: 500 });
      return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "hackathon", skills: [{ skills: "Rust", subskills: [] }] }));
    });
    for (let h = 0; h < 48; h++) {
      vi.setSystemTime(t0 + h * 3_600_000);
      await collectSuperteam({ DB: db } as Env).catch(() => undefined);
    }
    const n = (await db.prepare("SELECT COUNT(*) AS n FROM events WHERE json_extract(subject,'$.listingSlug') LIKE 'good-%'").first<{ n: number }>())!.n;
    expect(n).toBe(3);
  });
});
