import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

const NOW = new Date("2026-12-11T00:00:00Z");
const URL_ = "https://hack.example.org/solana";
const QUOTE = "Submissions close December 20, 2026";
const cand = { title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: QUOTE };

// Runs the real verify() against a stubbed web whose page has the given <title>.
async function webTitle(title: string): Promise<string | undefined> {
  vi.stubGlobal("fetch", async (u: string) => {
    if (u.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /", { status: 200 });
    return new Response(`<html><head><title>${title}</title></head><body>Solana hackathon. ${QUOTE}</body></html>`, { status: 200 });
  });
  const e = await verify(cand, NOW, new Map());
  return e?.evidence.title;
}

// Collector-shaped web find (discovery.ts verify output) with one extra requirements block.
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["rust", "video"], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk11", () => {
  it("D1: a web page title longer than 200 units is stored with its cut marked by an ellipsis", async () => {
    const t = await webTitle("A".repeat(300));
    expect(t).toBeDefined();
    expect(t!.length).toBeLessThanOrEqual(200);
    expect(t!.endsWith("…")).toBe(true);
  });
  it("D1b: a web page title cut at 200 units never leaves half of an emoji", async () => {
    const t = await webTitle("A".repeat(199) + "\u{1F600}" + "B".repeat(20));
    expect(t).toBeDefined();
    expect(t!).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });
  it("D2: an event from the web is never pushed, even when it carries skills that match the user", () => {
    const web: Event = { id: "w1", type: "opportunity", observedAt: ago(0), deadline: ahead(3), subject: {},
      evidence: { source: "web", url: "https://example.org/h", listingType: "hackathon", title: "Web Hack", deadlineQuote: "q", foundBy: "m" },
      requirements: { skills: ["Rust", "Video"] } };
    const r = rank(base, [web], NOW);
    expect(r.push).toBeUndefined();
  });
});
