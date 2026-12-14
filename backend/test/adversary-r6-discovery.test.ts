import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeUrl, pageText, quoteNamesDate, robotsAllows, verify } from "../src/collectors/discovery";
import { ms as budget } from "./support/budget";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");

describe("adversary r6: discovery", () => {
  it("a trailing-dot hostname does not bypass the blocked-host list", () => {
    for (const u of ["https://x.com./a", "https://superteam.fun./earn", "https://devpost.com./x", "https://www.twitter.com./a", "https://jobs.solana.com./"]) {
      expect(normalizeUrl(u), u).toBeUndefined();
    }
  });
  it("a blocked host is never fetched, even written with a trailing dot", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { fetched.push(u); return new Response("Solana. Submissions close December 20, 2026"); });
    await verify({ title: "Some Solana Thing", url: "https://x.com./post/1", kind: "bounty", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026" }, NOW, new Map());
    expect(fetched).toEqual([]);
  });
  it("robots.txt wildcard and end-anchor rules are honoured", () => {
    expect(robotsAllows("User-agent: *\nDisallow: /*/apply", "/hack/apply")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*?ref=", "/hack?ref=1")).toBe(false);
    expect(robotsAllows("User-agent: *\nDisallow: /*.html$", "/hack.html")).toBe(false);
  });
  it("pageText on a hostile 1 MB page with unclosed <script> tags takes under 50 ms wall clock (200 ms on CI)", () => {
    const html = "<script>".repeat(120_000);
    const t0 = performance.now();
    pageText(html);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(budget(50));
  });
  it("a quote that states a different year does not name the claimed date", () => {
    expect(quoteNamesDate("Submissions closed December 20, 2024", "2026-12-20T23:59:00Z", new Date("2026-12-11T00:00:00Z"))).toBe(false);
  });
});
