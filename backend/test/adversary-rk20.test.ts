import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteNamesDate, verify } from "../src/collectors/discovery";

// Adversary pass rk20. Built with the repo's own verify() against a stubbed web.
afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const DEADLINE = "2026-12-20T23:59:00Z";
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: DEADLINE, deadlineQuote });

describe("adversary rk20", () => {
  // Spec (brief): "it must state the claimed deadline: the year that counts is the one written with the date".
  // A year written in front of the date ("2027 December 20") is written with the date, but only a year after
  // it is read, so the quote is taken as year-less and "next occurrence" vouches for 2026-12-20.
  it("D1: a year written before the date (2027 December 20) does not state the deadline 2026-12-20", async () => {
    const q = "Submission deadline: 2027 December 20";
    expect(quoteNamesDate(q, DEADLINE, NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  it("D1b: the same with the year before a day-first date (2027, 20 December)", async () => {
    const q = "Submission deadline: 2027, 20 December";
    expect(quoteNamesDate(q, DEADLINE, NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  // A range's year belongs to its dates: "December 20-22, 2027" is 2027, not the next December 20.
  it("D2: a date range with its year after the range (December 20-22, 2027) does not state 2026-12-20", async () => {
    const q = "Submissions close December 20-22, 2027";
    expect(quoteNamesDate(q, DEADLINE, NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  it("control: a year-less date that is the next occurrence, and a date with its own matching year, still state it", () => {
    expect(quoteNamesDate("Submissions close December 20", DEADLINE, NOW)).toBe(true);
    expect(quoteNamesDate("Submissions close December 20, 2026", DEADLINE, NOW)).toBe(true);
    expect(quoteNamesDate("Submissions close 2026 December 20", DEADLINE, NOW)).toBe(true);
  });
});
