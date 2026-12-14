import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteNamesDate, verify } from "../src/collectors/discovery";

// Adversary pass rk19. Built with the repo's own verify() against a stubbed web.
afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const NOW = new Date("2026-12-11T00:00:00Z");
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon Page</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote });

describe("adversary rk19", () => {
  // Spec (brief): a web deadline quote "must state the claimed deadline"; "a stored web deadline the page does
  // not state" is a defect. Month-and-day forms are matched as whole numbers ("December 2031" is not
  // December 20), but the ISO form is a bare substring test, so a longer number vouches for a date.
  it("D1: an ISO date glued to more digits (2026-12-2031) does not state the deadline 2026-12-20", async () => {
    const q = "Reference code 2026-12-2031 is on every form";
    expect(quoteNamesDate(q, "2026-12-20T23:59:00Z", NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  it("D1b: an ISO date with digits glued in front (12026-12-20) does not state the deadline either", async () => {
    const q = "Reference code 12026-12-20 is on every form";
    expect(quoteNamesDate(q, "2026-12-20T23:59:00Z", NOW)).toBe(false);
    stub(`<p>Solana hackathon. ${q}.</p>`);
    expect(await verify(claim(q), NOW, new Map())).toBeUndefined();
  });
  it("control: a whole ISO date still states the deadline", () => {
    expect(quoteNamesDate("Submissions close 2026-12-20 at midnight", "2026-12-20T23:59:00Z", NOW)).toBe(true);
  });
});
