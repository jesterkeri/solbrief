import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const NOW = new Date("2026-12-11T00:00:00Z");
const page = (body: string) => `<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`;
const run = (body: string, prize: string) => {
  stub(page(body));
  return verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20", prize }, NOW, new Map());
};

describe("adversary rk25", () => {
  // Spec: "no title when that first one has under 3 characters as people see them" and "only non-space
  // characters count toward a title's 3". Zero width spaces are invisible spaces: people see no characters.
  it("T1: a title made of three zero width spaces is no title", () => {
    expect(scanPage("<html><head><title>&#x200B;&#x200B;&#x200B;</title></head><body>x</body></html>").title).toBeUndefined();
  });
  it("T2: a title of two letters and one zero width space is no title", () => {
    expect(scanPage("<html><head><title>A&#8203;B</title></head><body>x</body></html>").title).toBeUndefined();
  });

  // Spec: a web prize is stored only when one place in the visible text has it "as a whole figure".
  // "1 500 USDC" (space as thousands separator, common in French and Swiss pages) is 1500, not 500.
  it("P1: '500 USDC' is not a whole figure inside '1 500 USDC' (space thousands separator)", async () => {
    const e = await run("<p>Solana hackathon. Grand prize 1 500 USDC. Submissions close December 20, 2026.</p>", "500 USDC");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
  it("P2: '500 USDC' is not a whole figure inside '1&nbsp;500 USDC' (no-break space thousands separator)", async () => {
    const e = await run("<p>Solana hackathon. Grand prize 1&nbsp;500 USDC. Submissions close December 20, 2026.</p>", "500 USDC");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
});
