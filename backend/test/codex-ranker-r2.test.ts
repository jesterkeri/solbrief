import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Constructed inputs reproducing Codex ranker r2 findings 1 and 2.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };

describe("codex ranker r2", () => {
  it("F1: a web find sorts after a held-only event, even when it scores higher", () => {
    const web: Event = { id: "web1", type: "opportunity", observedAt: ago(0), deadline: ahead(1), subject: {}, evidence: { source: "web", url: "https://example.org/h", listingType: "hackathon", title: "Web Hack", deadlineQuote: "q", foundBy: "m" } };
    const held: Event = { id: "pm", type: "price_move", observedAt: ago(30), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 8 } };
    const r = rank({ ...base, holdings: { BONK: 10 } }, [web, held], now);
    expect(r.feed.map((e) => e.id)).toEqual(["pm", "web1"]);
    expect(r.push).toBeUndefined();
  });
  it("F2: Global with restrictive eligibility quotes the restriction and claims nothing broader", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(1), deadline: ahead(12), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], region: ["Global"], eligibility: "US residents only" } };
    const why = rank({ ...base, skills: ["video"], region: "Nigeria" }, [e], now).reasons.op!.join(" ");
    expect(why).toContain('Its region is listed as Global; the listing asks: "US residents only".');
    expect(why).not.toContain("everyone");
  });
  it("F2: a listed region matching the user also quotes the eligibility text", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(1), deadline: ahead(12), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], region: ["Nigeria"], eligibility: "Applicants must answer: portfolio link" } };
    expect(rank({ ...base, skills: ["video"], region: "Nigeria" }, [e], now).reasons.op!.join(" ")).toContain('It is listed for your region; the listing asks: "Applicants must answer: portfolio link".');
  });
});
