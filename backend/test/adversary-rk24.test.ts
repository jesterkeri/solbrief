import { afterEach, describe, expect, it, vi } from "vitest";
import { pageTitle, quoteNamesDate, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));

// Spec (brief, discovery): a web deadline quote "must state the claimed deadline" and "a stored web deadline
// the page does not state" is a defect. "may" is an English word as well as a month: a quote that says
// how many teams may do something states no date.
describe("adversary rk24 a month word that is also an English word", () => {
  for (const q of ["Up to 20 may submit a project", "The top 20 may receive a prize", "Teams of 20 may apply together"]) {
    it(`D1: "${q}" does not state the deadline 2027-05-20`, async () => {
      expect(quoteNamesDate(q, "2027-05-20T12:00:00Z", NOW), q).toBe(false);
    });
  }
  it("D1: end to end, a page with no date does not store a deadline", async () => {
    stub("<p>Solana hackathon. Up to 20 may submit a project per team.</p>");
    const e = await verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2027-05-20T12:00:00Z", deadlineQuote: "Up to 20 may submit a project" }, NOW, new Map());
    expect(e?.deadline, JSON.stringify(e?.evidence.deadlineQuote)).toBeUndefined();
  });
});

describe("adversary rk24 control: the month May still states a date", () => {
  for (const q of ["Applications close 20 May", "Applications close May 20", "Applications close 20th of May"]) {
    it(`"${q}" states 2027-05-20`, () => {
      expect(quoteNamesDate(q, "2027-05-20T12:00:00Z", NOW)).toBe(true);
    });
  }
});

// Spec: "a page title ... with no title when that first one has under 3 characters as people see them" and
// "nothing stands in for missing text". A title of three no-break spaces shows nothing at all.
describe("adversary rk24 blank titles", () => {
  it("D2: a title that is only no-break spaces is no title", () => {
    expect(pageTitle("<html><head><title>&nbsp;&nbsp;&nbsp;</title></head><body>x</body></html>")).toBeUndefined();
  });
});

// Spec: "a web title collapses only ASCII whitespace and control characters". U+0081 and U+0085 are
// control characters (a browser reads &#x81; as U+0081), so they are collapsed like the C0 ones.
describe("adversary rk24 C1 control characters in a title", () => {
  for (const [name, html] of [["reference &#x81;", "Solana&#x81;Hackathon Spring"], ["raw U+0085", "Solana\u0085Hackathon Spring"]] as const) {
    it(`D3: ${name} is collapsed to a space`, () => {
      expect(pageTitle(`<html><head><title>${html}</title></head><body>x</body></html>`)).toBe("Solana Hackathon Spring");
    });
  }
});
