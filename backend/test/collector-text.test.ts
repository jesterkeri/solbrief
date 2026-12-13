import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";
import { toEvent } from "../src/collectors/superteam";

// Follow-ups to adversary rk15's suspicions (each fails on 34e4bbb).
afterEach(() => vi.unstubAllGlobals());
const URL_ = "https://hack.example.org/solana";
const now = new Date("2026-12-11T00:00:00Z");
const stub = (body: string) =>
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : u === URL_ ? new Response(`<html><head><title>Solana Hackathon</title></head><body>${body}</body></html>`) : new Response("nf", { status: 404 }));
const claim = (deadlineQuote: string) => ({ title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote });

describe("collector text follow-ups", () => {
  it("a quote without a year cannot stand for a deadline the page dates to another year", async () => {
    stub("<p>Solana hackathon. Submissions close December 20, 2025.</p>");
    expect(await verify(claim("Submissions close December 20"), now, new Map())).toBeUndefined();
  });
  it("the year the page states right after the quoted date is kept in the stored quote", async () => {
    stub("<p>Solana hackathon. Submissions close December 20, 2026.</p>");
    expect((await verify(claim("Submissions close December 20"), now, new Map()))?.evidence.deadlineQuote).toBe("Submissions close December 20, 2026");
  });
  it("a blank skill name is not stored as a skill", async () => {
    const e = await toEvent({ slug: "b", title: "T", type: "bounty", skills: [{ skills: "  ", subskills: ["", "Video"] }] });
    expect(e.requirements?.skills).toEqual(["Video"]);
  });
});

describe("collector text follow-ups (rk16)", () => {
  it("skill names are stored without outer whitespace", async () => {
    const e = await toEvent({ slug: "s", title: "T", type: "bounty", skills: [{ skills: "Rust ", subskills: [" Video"] }] });
    expect(e.requirements?.skills).toEqual(["Rust", "Video"]);
  });
});
