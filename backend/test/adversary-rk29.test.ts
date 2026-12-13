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
// magnitude word is used." The separator checks look at only 1 to 2 non-letter characters next to the
// figure. Digit groups split by markup (the scanner puts a space at every tag boundary) or by an
// invisible character put 3 characters between the groups, and the figure is read as whole.
describe("adversary rk29 D1: a prize that is a digit group of a larger figure is refused", () => {
  const cases: [string, string, string][] = [
    ["tail, markup split", "<p>Solana hackathon. Grand prize <span>1</span>,<span>500</span> USDC. Submissions close December 20, 2026.</p>", "500 USDC"],
    ["tail, zero width spaces", "<p>Solana hackathon. Grand prize 1​,​500 USDC. Submissions close December 20, 2026.</p>", "500 USDC"],
    ["head, markup split", "<p>Solana hackathon. Grand prize <span>$500</span>,<span>000</span>. Submissions close December 20, 2026.</p>", "$500"],
    ["head, comma and line break", "<p>Solana hackathon. Grand prize $500,\n000. Submissions close December 20, 2026.</p>", "$500"],
    ["head, zero width spaces", "<p>Solana hackathon. Grand prize $500​,​000. Submissions close December 20, 2026.</p>", "$500"],
  ];
  for (const [name, body, prize] of cases) {
    it(name, async () => {
      const e = await run(body, prize);
      expect(e).toBeDefined();
      expect(e!.evidence.prizeText).toBeUndefined();
    });
  }
});

// Spec (brief): "no title when that first one has under 3 characters as people see them" and "only visible
// characters (not spaces, not Unicode format characters) count toward a title's 3". The count removes the
// zero width joiners first and then counts clusters, so a joined emoji (one character to a reader) is
// counted as its parts: a title that is one family emoji, or two joined emoji, is stored.
import { pageTitle } from "../src/collectors/discovery";
describe("adversary rk29 D2: a joined emoji is one character toward a title's 3", () => {
  const FAMILY = "\u{1F468}‍\u{1F469}‍\u{1F467}"; // one family emoji: 1 character as people see it
  const TECH = "\u{1F469}‍\u{1F4BB}";                   // woman technologist
  const cases: [string, string][] = [
    ["one family emoji", FAMILY],
    ["two joined emoji", TECH + TECH],
    ["a joined emoji and a letter", FAMILY + "a"],
  ];
  for (const [name, title] of cases) {
    it(`${name} is under 3 characters, so no title`, () => {
      expect(Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(title)).length).toBeLessThan(3);
      expect(pageTitle(`<html><head><title>${title}</title></head><body>Solana</body></html>`)).toBeUndefined();
    });
  }
  it("control: three visible characters is a title", () => {
    expect(pageTitle("<html><head><title>\u{1F468}‍\u{1F469}ab</title></head><body>Solana</body></html>")).toBeDefined();
  });
});
