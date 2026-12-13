import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const Q = "Submissions close December 20";
const run = (body: string, prize: string) => {
  stub(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`);
  return verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: Q, prize }, NOW, new Map());
};

// Spec (brief): "A prize is refused when it could be any part of a larger figure, whatever separator,
// markup, invisible character or magnitude word is used." The separator look-around reads at most four
// non-letter characters next to the figure; five invisible characters (zero width space, soft hyphen)
// between the digit groups of "1,500 USDC" or "$500,000" hide the larger figure, and a part is stored.
describe("adversary rk30 D1: more than four invisible characters between digit groups", () => {
  const ZW = "​".repeat(5), SHY = "­".repeat(5);
  const cases: [string, string, string][] = [
    ["tail, 5 zero width spaces", `<p>Solana hackathon. Grand prize 1${ZW},500 USDC. Submissions close December 20, 2026.</p>`, "500 USDC"],
    ["tail, 5 soft hyphens", `<p>Solana hackathon. Grand prize 1${SHY},500 USDC. Submissions close December 20, 2026.</p>`, "500 USDC"],
    ["head, 5 zero width spaces", `<p>Solana hackathon. Grand prize $500${ZW},000. Submissions close December 20, 2026.</p>`, "$500"],
    ["head, 5 soft hyphens", `<p>Solana hackathon. Grand prize $500${SHY},000. Submissions close December 20, 2026.</p>`, "$500"],
  ];
  for (const [name, body, prize] of cases) {
    it(name, async () => {
      const e = await run(body, prize);
      expect(e).toBeDefined();
      expect(e!.evidence.prizeText).toBeUndefined();
    });
  }
});
