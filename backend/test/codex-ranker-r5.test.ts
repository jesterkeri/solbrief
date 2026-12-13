import { describe, expect, it } from "vitest";
import { toEvent } from "../src/collectors/superteam";
import { cutText } from "../src/values";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Codex ranker r5 F1: the ranker rewrote any title ending in a regional indicator or a joiner, even a
// complete one. Titles are now quoted as stored, and the collector marks its own cuts.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const user: UserProfile = { followedTokens: ["SOL"], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };
const move: Event = { id: "pm", type: "price_move", observedAt: ago(0), subject: { token: "SOL" }, evidence: { source: "coingecko", pctMove: 30 } };
const web = (title: string): Event => ({ id: "w", type: "opportunity", observedAt: ago(1), subject: {}, evidence: { source: "web", title, listingType: "project" } });

describe("Codex ranker r5", () => {
  for (const title of ["Project \u{1F1F3}", "Team‍", "Build \u{1F1F3}\u{1F1EC}"]) {
    it(`a complete title ${JSON.stringify(title)} is quoted unchanged`, () => {
      const r = rank(user, [move, web(title)], now);
      expect(r.push?.id).toBe("pm");
      expect(r.runnerUp).toContain(`"${title}"`);
      expect(r.runnerUp).not.toContain("…");
    });
  }
  it("the collector cuts a long title between whole characters and marks the cut", async () => {
    const title = "a".repeat(198) + "\u{1F1F3}\u{1F1EC} launch week";
    const e = await toEvent({ slug: "t", title, type: "bounty", publishedAt: ago(30), skills: [{ skills: "Video", subskills: [] }] });
    expect(e.evidence.title).toBe("a".repeat(198) + "…");
    expect(await toEvent({ slug: "t", title: "a".repeat(200), type: "bounty", publishedAt: ago(30) }).then((x) => x.evidence.title)).toBe("a".repeat(200));
  });
  it("cutText keeps text within the limit and never splits a character", () => {
    expect(cutText("ab\u{1F468}‍\u{1F469}", 5)).toBe("ab…");
    expect(cutText("abc", 3)).toBe("abc");
    expect(cutText("abcd", 3)).toBe("ab…");
  });
  it("more than ten eligibility questions are marked as left out", async () => {
    const eligibility = Array.from({ length: 12 }, (_, i) => ({ question: `Q${i + 1}` }));
    const e = await toEvent({ slug: "q", title: "T", type: "bounty", publishedAt: ago(30), eligibility });
    expect(e.requirements?.eligibility).toBe("Applicants must answer: Q1; Q2; Q3; Q4; Q5; Q6; Q7; Q8; Q9; Q10; …");
  });
  it("free-text requirements over 1000 units are cut with an ellipsis", async () => {
    const e = await toEvent({ slug: "r", title: "T", type: "bounty", publishedAt: ago(30), requirements: "x".repeat(1001) });
    expect(e.requirements?.eligibility).toBe("x".repeat(999) + "…");
  });
});
