import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Constructed inputs reproducing Codex ranker r2 findings 1 and 2.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };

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

describe("rk5 test-quality follow-ups", () => {
  it("two equal moves on one token: the runner-up never repeats the pushed event's own label", () => {
    // Changed (disclosed, adversary rk42c): two copies with the same token, time and move are now one
    // reading, so "b" is a separate reading 6 seconds older. Assertions unchanged.
    const mk = (id: string, h: number): Event => ({ id, type: "price_move", observedAt: ago(h), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 10 } });
    const r = rank({ ...base, followedTokens: ["BONK"] }, [mk("a", 0), mk("b", 0.001)], now);
    expect(r.push?.id).toBe("a");
    expect(r.runnerUp).toMatch(/^Another event like it /);
    expect(r.runnerUp).not.toContain("BONK's 10% rise");
  });
  it("a pctMove past the corrupt-data cap is dropped, so no exponent ever prints", () => {
    const e: Event = { id: "x", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 1e25 } };
    const r = rank({ ...base, followedTokens: ["BONK"] }, [e], now);
    expect(r.feed).toHaveLength(0);
    expect(JSON.stringify(r)).not.toMatch(/e\+\d|Infinity|NaN/);
  });
});
