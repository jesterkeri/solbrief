import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteNamesDate, verify } from "../src/collectors/discovery";

// Adversary pass rk21. Built with the repo's own verify() against a stubbed web.
afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const DEADLINE = "2026-12-20T23:59:00Z";
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: DEADLINE, deadlineQuote });

describe("adversary rk21", () => {
  // Spec (brief item 7): "a quote that writes any other year anywhere is not trusted for the deadline".
  // The ISO branch of quoteNamesDate returns true before the other-year check runs.
  it("D1: a quote with an ISO date of the deadline and another year (2027) is not trusted", async () => {
    const q = "Posted 2026-12-20, the deadline is 2027-03-01";
    expect(quoteNamesDate(q, DEADLINE, NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  it("control: a whole ISO date alone still states the deadline", () => {
    expect(quoteNamesDate("Submissions close 2026-12-20", DEADLINE, NOW)).toBe(true);
  });
});
