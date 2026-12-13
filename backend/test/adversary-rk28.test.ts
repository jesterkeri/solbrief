import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const Q = "Submissions close December 20";
const run = (body: string, prize?: string) => {
  stub(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`);
  return verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: Q, ...(prize ? { prize } : {}) }, NOW, new Map());
};

// Spec (brief): "A prize is refused when it could be any part of a larger figure, whatever separator or
// magnitude word is used." The magnitude list in discovery.ts covers only some singular forms, so a prize
// such as "₹5" is stored for a page that says "₹5 lakhs" (500,000 rupees).
describe("adversary rk28 D1: a prize followed by a magnitude word is refused", () => {
  const cases: [string, string][] = [
    ["₹5 lakhs", "₹5"], ["₹5 crores", "₹5"], ["₹5 Cr", "₹5"], ["$5 bln", "$5"], ["$5 mill", "$5"], ["$5 thousands", "$5"],
  ];
  for (const [fig, prize] of cases) {
    it(`page says "${fig}", model says "${prize}"`, async () => {
      const e = await run(`<p>Solana hackathon. Grand prize ${fig}. Submissions close December 20, 2026.</p>`, prize);
      expect(e).toBeDefined(); // the listing itself is fine; only the prize must be dropped
      expect(e!.evidence.prizeText).toBeUndefined();
    });
  }
  it("control: a whole prize is still stored", async () => {
    const e = await run("<p>Solana hackathon. Grand prize $5 in tokens. Submissions close December 20, 2026.</p>", "$5");
    expect(e?.evidence.prizeText).toBe("$5");
  });
});

// Spec (brief): "the page text within 40 characters around the quote is held to the same rules (a year
// there belongs to the date; another year there means no deadline)". The window is cut at exactly 40
// characters, so a year whose first digits fall 41 characters away is read as "027", not 2027, and the
// deadline is trusted.
describe("adversary rk28 D2: a year straddling the 40-character window edge still counts", () => {
  it("control: the same year 30 characters before the quote means no deadline", async () => {
    expect(await run("<p>Solana hackathon. 2027 " + "x".repeat(25) + ` ${Q}.</p>`)).toBeUndefined();
  });
  // Changed when kept: pad 39 removed. There the year lies wholly outside the stated 40-character window,
  // where a year is accepted by design; pads 35-38 are the ones the window edge cuts.
  for (const pad of [35, 36, 37, 38]) {
    it(`year starts ${pad + 6} characters before the quote`, async () => {
      expect(await run("<p>Solana hackathon. 2027 " + "x".repeat(pad) + ` ${Q}.</p>`)).toBeUndefined();
    });
  }
  it("same on the right: a year that ends 41 characters after the quote", async () => {
    expect(await run(`<p>Solana hackathon. ${Q}. ` + "x".repeat(34) + " 2027</p>")).toBeUndefined();
  });
});
