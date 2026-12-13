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

describe("adversary rk26", () => {
  // Spec: "a web prize is stored only when one place in the page's visible text has it ... as a whole
  // figure". "$500" is the first part of "$500 000" (five hundred thousand, space as thousands separator).
  it("P1: '$500 USDC' is not a whole figure inside '$500 000 USDC' (space thousands separator)", async () => {
    const e = await run("<p>Solana hackathon. Grand prize $500 000 USDC. Submissions close December 20, 2026.</p>", "$500");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
  it("P2: '500 USDC' is not a whole figure inside '500&nbsp;000 USDC'", async () => {
    const e = await run("<p>Solana hackathon. Grand prize 500&nbsp;000 USDC. Submissions close December 20, 2026.</p>", "500");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
  it("P3: '$5' is not a whole figure inside '$5 million'", async () => {
    const e = await run("<p>Solana hackathon. Grand prize $5 million. Submissions close December 20, 2026.</p>", "$5");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
});
