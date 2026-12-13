import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const NOW = new Date("2026-12-11T00:00:00Z");
const page = (body: string) => `<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`;

describe("adversary rk17", () => {
  it("P1: a prize is stored only when the page shows that figure whole and in that case at one place; an exact-case copy glued inside a larger figure plus a whole copy in another case must not vouch for it", async () => {
    // "500 USDC" appears exactly only inside "1500 USDC" (a different figure); the whole figure "500" appears as "500 Usdc".
    stub(page("<p>Solana hackathon. Grand prize 1500 USDC. Runner-up 500 Usdc. Submissions close December 20, 2026.</p>"));
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20", prize: "500 USDC" }, NOW, new Map());
    expect(e).toBeDefined();
    expect(e!.evidence.prizeText).toBeUndefined();
  });

  it("Y1: a stored web deadline in a year the page does not state for that date is refused (quote has 'December 20' and an unrelated 2027)", async () => {
    stub(page("<p>Solana hackathon. Registration closes December 20. The 2027 cohort starts in March.</p>"));
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2027-12-20T23:59:00Z", deadlineQuote: "Registration closes December 20. The 2027 cohort starts in March" }, NOW, new Map());
    expect(e).toBeUndefined();
  });
});
