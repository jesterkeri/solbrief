import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteNamesDate, robotsAllows, verify } from "../src/collectors/discovery";
import { ms as budget } from "./support/budget";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const base = { title: "x", url: "https://hack.example.org/solana", kind: "hackathon" as const };

function stubWeb(pages: Record<string, string>) {
  vi.stubGlobal("fetch", async (u: string) => (pages[u] !== undefined ? new Response(pages[u]) : new Response("nf", { status: 404 })));
}

describe("adversary r7: discovery", () => {
  it("a quote that names a different date is not accepted just because a bare number equals the claimed day", () => {
    // The quote's deadline is December 5; "20" is a team count. Claimed deadline is December 20.
    expect(quoteNamesDate("Top 20 teams must submit before December 5, 2026", "2026-12-20T23:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(false);
  });

  it("text inside an HTML comment or attribute that contains '>' is not visible page text", async () => {
    const quote = "Submissions close December 20, 2026";
    for (const hidden of [
      `<!-- note > Solana ${quote} -->`,
      `<img alt="a>Solana ${quote}" src="x.png">`,
    ]) {
      stubWeb({ "https://hack.example.org/solana": `<html><head><title>Plain Page</title></head><body><p>Nothing here.</p>${hidden}</body></html>` });
      const e = await verify({ ...base, deadline: "2026-12-20T23:59:00Z", deadlineQuote: quote }, NOW, new Map());
      expect(e, hidden).toBeUndefined();
    }
  });

  it("a bot-specific robots group overrides the * group (RFC 9309 s2.2.1)", () => {
    const r = "User-agent: SolBriefBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
    expect(robotsAllows(r, "/solana")).toBe(false);
  });

  it("robots matching for a hostile 64 KB robots.txt and a long path takes under 10 ms wall clock (40 ms on CI)", () => {
    const robots = "User-agent: *\n" + "Disallow: /*a\n".repeat(4500);
    const path = "/" + "b".repeat(20000);
    // Best of five, like the r8 pageText test: one cold call also times JIT warm-up and failed locally
    // at 14 ms (Codex readme r1, 2026-12-14). A blowup still fails, since every call is slow.
    let ms = Infinity;
    for (let n = 0; n < 5; n++) {
      const t0 = performance.now();
      robotsAllows(robots, path);
      ms = Math.min(ms, performance.now() - t0);
    }
    expect(ms).toBeLessThan(budget(10));
  });
});
