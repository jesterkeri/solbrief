import { afterEach, describe, expect, it, vi } from "vitest";
import { pageTitle, verify } from "../src/collectors/discovery";
import { toEvent } from "../src/collectors/superteam";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const DEADLINE = "2026-12-20T23:59:00Z";
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: DEADLINE, deadlineQuote });

// Spec (brief item 7): a page title has "its character references decoded once as a browser would" and "a web
// title collapses only ASCII whitespace and control characters". A browser reads &nbsp; and &#160; as U+00A0,
// which is not ASCII whitespace, so it stays and is never merged, trimmed or turned into a plain space.
describe("adversary rk23 title no-break space references", () => {
  for (const ref of ["&nbsp;", "&#160;", "&#xA0;", "&#xa0"]) {
    it(`D1: ${ref}${ref} in a title stays two no-break spaces`, () => {
      const t = pageTitle(`<html><head><title>Solana${ref}${ref}Hackathon Spring</title></head><body>x</body></html>`);
      expect(t).toBe("Solana  Hackathon Spring");
    });
  }
  it("D1: a leading no-break space reference is not trimmed", () => {
    expect(pageTitle("<html><head><title>&nbsp;Solana Hackathon</title></head><body>x</body></html>")).toBe(" Solana Hackathon");
  });
});

// Spec: "the year that counts is the one written with the date ... a quote that writes any other year anywhere
// is not trusted for the deadline; the page text within 40 characters around the quote is held to the same
// rules (a year there belongs to the date; another year there means no deadline)".
describe("adversary rk23 other years near the date", () => {
  for (const [name, text] of [
    ["2100", "Submissions close December 20, 2100."],
    ["1850", "Submissions close December 20, 1850."],
    ["2999", "Submissions close December 20, 2999."],
  ] as const) {
    it(`D2: a page writing ${name} with the date does not vouch for 2026-12-20`, async () => {
      stub(`<p>Solana hackathon. ${text}</p>`);
      const e = await verify(claim("Submissions close December 20"), NOW, new Map());
      expect(e?.deadline, JSON.stringify(e?.evidence.deadlineQuote)).toBeUndefined();
    });
  }
});

// Spec: "the Superteam eligibility text quotes the listing's requirements, or lists its application questions
// ...; absent when the listing states neither". Text of which not even one character fits is dropped.
describe("adversary rk23 superteam eligibility", () => {
  it("D3: requirements that cannot be stored do not hide the listing's application questions", async () => {
    const huge = "a" + "́".repeat(1100); // one character as people see it, over the 1000 bound
    const e = await toEvent({ slug: "x1", title: "T", requirements: huge, eligibility: [{ question: "Do you hold a visa?" }] }, "x1");
    expect(e.requirements?.eligibility).toBe("The application asks: Do you hold a visa?");
  });
});
