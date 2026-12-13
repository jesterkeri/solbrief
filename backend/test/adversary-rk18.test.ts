import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";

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

describe("adversary rk18", () => {
  // Spec section 7: a web prize is stored only when one place in the page's visible text has it as a whole figure.
  it("Q1: '500 USDC' is not a whole figure inside '1,500 USDC' (thousands separator before it)", async () => {
    const e = await run("<p>Solana hackathon. Grand prize 1,500 USDC. Submissions close December 20, 2026.</p>", "500 USDC");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
  it("Q2: '5 SOL' is not a whole figure inside '0.5 SOL' (decimal point before it)", async () => {
    const e = await run("<p>Solana hackathon. Grand prize 0.5 SOL. Submissions close December 20, 2026.</p>", "5 SOL");
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });
});

import { toEvent } from "../src/collectors/superteam";
describe("adversary rk18 cut", () => {
  // Spec section 7: a stored title is the listing's title; nothing stands in for missing text. A title
  // that is one long character cluster (a base letter with 300 combining marks) followed by more letters
  // is cut to a bare ellipsis, which people read as the whole title.
  it("C1: a long title whose first character cluster exceeds the bound is not stored as a bare ellipsis", async () => {
    const title = "a" + "́".repeat(300) + "bcd";
    const e = await toEvent({ slug: "zalgo", title });
    expect(e.evidence.title === undefined || e.evidence.title.replace(/…/g, "").length > 0).toBe(true);
  });
});
