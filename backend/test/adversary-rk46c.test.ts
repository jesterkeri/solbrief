import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => vi.unstubAllGlobals());

// Adversary pass rk46c. Spec (brief, rk45 and the goal "hostile but collector-shaped input must cost at most
// its own item, never the whole response"): a /live page's excludeIds[] must stay a sane URL, and a page
// answer within the 512 KB cap must not stop the run. Superteam's listing ids are strings; nothing bounds
// their length, and the collector copies every id of page 1 into the page-2 URL.
describe("rk46c: long listing ids in a /live answer", () => {
  it("do not make the next page's URL too long for the server, which would fail the whole run", async () => {
    const { db } = makeD1();
    const fat = "x".repeat(9000); // 50 items of this size are 450 KB, inside the 512 KB response cap
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `${i}-${fat}`, slug: `l-${i}`, status: "OPEN" }));
    let longest = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      longest = Math.max(longest, u.length);
      if (u.length > 16_000) return new Response("URI too long", { status: 414 }); // typical server/CDN request-line limit
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") return new Response(url.searchParams.has("excludeIds[]") ? "[]" : JSON.stringify(items));
      if (url.pathname === "/api/hackathon") return new Response("[]");
      const slug = url.pathname.split("/").pop();
      return new Response(JSON.stringify({ slug, status: "OPEN", title: "T", type: "bounty", skills: [] }));
    });
    const inserted = await collectSuperteam({ DB: db } as Env);
    expect(longest).toBeLessThanOrEqual(16_000);
    expect(inserted).toBeGreaterThan(0);
  });
});

describe("rk46c: the ranker takes any number of price readings", async () => {
  const { rank } = await import("../src/ranker");
  it("200,000 distinct price events rank without a stack or argument-count error", () => {
    const now = new Date("2026-12-13T12:00:00Z");
    const evs = Array.from({ length: 200_000 }, (_, i) => ({ id: `pm_${i}`, type: "price_move" as const, observedAt: new Date(now.getTime() - (i % 1000) * 1000).toISOString(), subject: { token: "BONK" }, evidence: { source: "coingecko" as const, pctMove: 10 + (i % 997) / 1000 } }));
    expect(() => rank({ followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] }, evs, now)).not.toThrow();
  });
});
