import { afterEach, describe, expect, it, vi } from "vitest";
import { quoteNamesDate, verify } from "../src/collectors/discovery";
import { toEvent } from "../src/collectors/superteam";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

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

describe("collector text follow-ups (rk17)", () => {
  it("an optional question with its mark stays within 200 units", async () => {
    const e = await toEvent({ slug: "o", title: "T", type: "bounty", eligibility: [{ question: "q".repeat(300), optional: true }] });
    const q = e.requirements!.eligibility!.replace("The application asks: ", "");
    expect(q.length).toBeLessThanOrEqual(200);
    expect(q.endsWith("… (optional)")).toBe(true);
  });
  it("a held-only runner-up is not said to have qualified", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
    const user: UserProfile = { followedTokens: ["JUP"], followedPools: [], holdings: { BONK: 5 }, skills: [], declaredPackages: {}, pushedEventIds: [] };
    const top: Event = { id: "a", type: "price_move", observedAt: ago(0), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } };
    const held: Event = { id: "b", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 9 } };
    const r = rank(user, [top, held], now);
    expect(r.push?.id).toBe("a");
    expect(r.runnerUp).not.toMatch(/qualified/);
  });
});

describe("collector text follow-ups (rk18)", () => {
  const huge = "a" + "́".repeat(1200); // one character people see, longer than any bound
  it("text with no whole character inside its bound is not stored as a bare ellipsis", async () => {
    const e = await toEvent({ slug: "z", title: "T", type: "bounty", requirements: huge, sponsor: { name: huge } });
    expect(e.requirements?.eligibility).toBeUndefined();
    expect(e.evidence.sponsor).toBeUndefined();
    const q = await toEvent({ slug: "z2", title: "T", type: "bounty", eligibility: [{ question: huge, optional: true }, { question: "Q2" }] });
    expect(q.requirements?.eligibility).toBe("The application asks: Q2");
  });
});

describe("collector text follow-ups (rk19)", () => {
  it("a year after a tag boundary still belongs to the date", async () => {
    vi.stubGlobal("fetch", async (u: string) =>
      u.endsWith("/robots.txt") ? new Response("", { status: 404 })
        : u === URL_ ? new Response(`<html><head><title>Solana Hackathon</title></head><body><p>Solana hackathon. Submissions close <span>December 20</span>, 2025.</p></body></html>`) : new Response("nf", { status: 404 }));
    expect(await verify(claim("Submissions close December 20"), now, new Map())).toBeUndefined();
  });
});

describe("collector text follow-ups (rk20)", () => {
  const at = new Date("2026-12-11T00:00:00Z");
  it("a year written before the date counts as its year", () => {
    expect(quoteNamesDate("Deadline: 2026 December 20", "2026-12-20T23:59:00Z", at)).toBe(true);
    expect(quoteNamesDate("Deadline: 2027 December 20", "2027-12-20T23:59:00Z", at)).toBe(true);
  });
  it("a figure's tail is not a day", () => {
    expect(quoteNamesDate("Prize 1,020 December", "2026-12-20T23:59:00Z", at)).toBe(false);
  });
});
