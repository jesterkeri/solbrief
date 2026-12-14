import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";

afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const stub = (html: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
const Q = "Submissions close December 20";
const run = (body: string) => {
  stub(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`);
  return verify({ title: "x", url: URL_, kind: "hackathon", deadline: "2026-12-20T23:59:00Z", deadlineQuote: Q }, NOW, new Map());
};
const TAIL = "Submissions close December 20, 2026.";


// Spec (brief): "a quote that writes any other year anywhere is not trusted for the deadline". A year written in
// fullwidth or Arabic-Indic digits is a year to a reader, but every year pattern reads [0-9] only, so the page
// "December 20, 2025" (fullwidth) is stored as support for a 2026 deadline.
describe("adversary rk31 D2: a year written in non-ASCII digits", () => {
  it("control: the same page with an ASCII 2026 is accepted", async () => {
    expect(await run(`Solana hackathon. ${TAIL}`)).toBeDefined();
  });
  for (const [name, year] of [["fullwidth", "２０２５"], ["Arabic-Indic", "٢٠٢٥"]] as const) {
    it(`${name} digits: December 20, 2025 does not vouch for a 2026 deadline`, async () => {
      expect(await run(`Solana hackathon. Submissions close December 20, ${year}.`)).toBeUndefined();
    });
  }
});

// Spec (brief): the deadline quote is "matched as whole words", and a prize must stand "as a whole figure". Both
// boundary tests read [a-z0-9] only, so a quote glued to a non-ASCII digit or letter ("December 20" in
// "December 20" + Arabic-Indic 3) and a prize glued to a non-ASCII letter ("500 USDC" in "e-acute500 USDC") count.
describe("adversary rk31 D3: whole-word boundaries are ASCII only", () => {
  for (const [name, tail] of [["an Arabic-Indic digit", "٣"], ["a fullwidth digit", "２"], ["a letter with an accent", "é"]] as const) {
    it(`a quote followed directly by ${name} is not found as whole words`, async () => {
      expect(await run(`Solana hackathon. Submissions close December 20${tail} here.`)).toBeUndefined();
    });
  }
  it("control: the same quote followed by a full stop is found", async () => {
    expect(await run("Solana hackathon. Submissions close December 20. Good luck.")).toBeDefined();
  });
});
