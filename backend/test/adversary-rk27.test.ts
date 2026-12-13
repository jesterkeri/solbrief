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

// Spec: "A prize is refused when it could be the tail or head of a larger figure" (brief; discovery.ts prize checks).
describe("adversary rk27: a prize is refused when it could be the tail or head of a larger figure", () => {
  const cases: [string, string, string][] = [
    ["tail, apostrophe thousands separator", "Grand prize 1'500 USDC.", "500 USDC"],
    ["tail, typographic apostrophe separator", "Grand prize 1’500 USDC.", "500 USDC"],
    ["head, mio suffix", "Grand prize $5 mio.", "$5"],
    ["head, apostrophe thousands", "Grand prize $500'000.", "$500"],
    ["head, trillion", "Grand prize $5 trillion.", "$5"],
  ];
  for (const [name, body, prize] of cases) {
    it(name, async () => {
      const e = await run(`<p>Solana hackathon. ${body} Submissions close December 20, 2026.</p>`, prize);
      expect(e).toBeDefined();
      expect(e!.evidence.prizeText).toBeUndefined();
    });
  }
});
