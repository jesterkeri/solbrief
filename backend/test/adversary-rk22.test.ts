import { afterEach, describe, expect, it, vi } from "vitest";
import { pageTitle, verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const DEADLINE = "2026-12-20T23:59:00Z";
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: DEADLINE, deadlineQuote });

// Spec (brief item 7): a web deadline "must state the claimed deadline: the year that counts is the
// one written with the date (right after or right before it)"; a stored quote is the page's own words.
// The page below writes the year 2025 with the date, so it does not state a 2026 deadline.
describe("adversary rk22", () => {
  for (const [name, page, q] of [
    ["year right before the date (2025 December 20)", "Solana hackathon. Submissions close 2025 December 20.", "December 20"],
    ["year before with comma (2025, December 20)", "Solana hackathon. Submissions close 2025, December 20.", "December 20"],
    ["year right before a day-first date (2025, 20 December)", "Solana hackathon. Submissions close 2025, 20 December.", "20 December"],
    ["year after a range (December 20-22, 2025)", "Solana hackathon. Submissions close December 20-22, 2025.", "Submissions close December 20"],
    ["year after a list (December 20 and 21, 2025)", "Solana hackathon. Submissions close December 20 and 21, 2025.", "Submissions close December 20"],
  ] as const) {
    it("D: a page that writes the year 2025 with the date does not vouch for 2026: " + name, async () => {
      stub(`<p>${page}</p>`);
      const e = await verify(claim(q), NOW, new Map());
      expect(e?.deadline, JSON.stringify(e?.evidence.deadlineQuote)).toBeUndefined();
    });
  }
  it("control: the same page with the year 2026 is accepted", async () => {
    stub(`<p>Solana hackathon. Submissions close 2026 December 20.</p>`);
    expect(await verify(claim("December 20"), NOW, new Map())).toBeDefined();
  });
});

// Spec (brief item 7): a page title is the page's first <title> text "decoded once as a browser would"; "a
// complete title or text is never altered". A browser collapses ASCII whitespace only, so U+3000 (the
// ideographic space CJK titles use) and a literal no-break space stay as the page wrote them.
describe("adversary rk22 title whitespace", () => {
  it("D2: a complete title keeps its ideographic space and no-break space", () => {
    const t = "\u65E5\u672C\u8A9E\u3000Solana\u00A0Hackathon";
    expect(pageTitle(`<html><head><title>${t}</title></head><body>x</body></html>`)).toBe(t);
  });
  it("control: a title with ASCII spaces only is kept", () => {
    expect(pageTitle("<html><head><title>Solana Hackathon 2026</title></head><body>x</body></html>")).toBe("Solana Hackathon 2026");
  });
});
