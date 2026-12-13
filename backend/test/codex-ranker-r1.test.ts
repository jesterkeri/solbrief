import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Constructed inputs reproducing Codex ranker r1 findings 2, 3 and 5.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };

describe("codex ranker r1", () => {
  it("F2: a listing with no region is not called open to everyone, and its stated eligibility is quoted", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(1), deadline: ahead(12), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], eligibility: "US residents only" } };
    const r = rank({ ...base, skills: ["video"], region: "Nigeria" }, [e], now);
    const why = r.reasons.op!.join(" ");
    expect(why).not.toContain("open to everyone");
    expect(why).toContain("region is not stated");
    expect(why).toContain('"US residents only"');
  });
  it("F2 (revised by Codex r2): Global reads as a listed region, never as open to everyone", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(1), deadline: ahead(12), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], region: ["Global"] } };
    const why = rank({ ...base, skills: ["video"] }, [e], now).reasons.op!.join(" ");
    expect(why).toContain("Its region is listed as Global.");
    expect(why).not.toContain("everyone");
  });
  it("F3: a higher-scoring event too old to push is explained by its age, not by mattering less", () => {
    // Strengthened after adversary rk8: the old event must really score higher than the push.
    const old: Event = { id: "pm", type: "price_move", observedAt: ago(60), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 30 } };
    const sdk: Event = { id: "sdk", type: "sdk_major", observedAt: ago(1), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 3 } };
    const user = { ...base, followedTokens: ["BONK"], holdings: { BONK: 1000 }, declaredPackages: { "@solana/kit": 2 } };
    // With nothing able to push, the feed is in score order within a tier: the old move scores higher.
    expect(rank({ ...user, pushedEventIds: ["sdk"] }, [old, sdk], now).feed.map((e) => e.id)).toEqual(["pm", "sdk"]);
    const r = rank(user, [old, sdk], now);
    expect(r.push?.id).toBe("sdk");
    expect(r.runnerUp).toContain("too old to send as an alert");
    expect(r.runnerUp).not.toContain("mattered more");
  });
  it("F3: a quiet window has no runner-up line", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(100), deadline: ahead(150), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], region: ["Global"] } };
    const r = rank({ ...base, skills: ["video"] }, [e, { ...e, id: "op2" }], now);
    expect(r.push).toBeUndefined();
    expect(r.runnerUp).toBeUndefined();
  });
  it("F5: two different events with one id give the same result in either order", () => {
    const a: Event = { id: "x", type: "price_move", observedAt: ago(2), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } };
    const b: Event = { ...a, observedAt: ago(1), evidence: { source: "coingecko", pctMove: 20 } };
    const u = { ...base, followedTokens: ["BONK"] };
    expect(JSON.stringify(rank(u, [a, b], now))).toBe(JSON.stringify(rank(u, [b, a], now)));
    expect(rank(u, [a, b], now).reasons.x!.join(" ")).toContain("20%");
  });
});

// F1 (Joshua 2026-12-11: alerts compete on urgency) and F4 (web finds: feed only, labelled).
const move = (id: string, pct: number, h = 0): Event => ({ id, type: "price_move", observedAt: ago(h), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: pct } });
const opp = (id: string, skills: string[], closeH: number | undefined, h = 0): Event => ({ id, type: "opportunity", observedAt: ago(h), ...(closeH === undefined ? {} : { deadline: ahead(closeH) }), subject: {}, evidence: { source: "superteam", title: id, listingType: "bounty" }, requirements: { skills, region: ["Global"] } });
const sdk = (h: number): Event => ({ id: "sdk", type: "sdk_major", observedAt: ago(h), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 3 } });
const all = { ...base, followedTokens: ["BONK"], skills: ["video", "design", "writing", "research"], declaredPackages: { "@solana/kit": 2 } };

describe("codex ranker r1 F1: cross-type urgency", () => {
  it("an opportunity closing within a day on two skills beats a fresh followed 8% move", () => {
    expect(rank(all, [move("pm", 8), opp("op", ["Video", "Design"], 5, 30)], now).push?.id).toBe("op");
  });
  it("an SDK major published a few hours ago beats a fresh followed 8% move", () => {
    expect(rank(all, [move("pm", 8), sdk(3)], now).push?.id).toBe("sdk");
  });
  it("a fresh followed 16% move beats the strongest opportunity and a fresh SDK major", () => {
    expect(rank(all, [move("pm", 16), opp("op", ["Video", "Design", "Writing", "Research"], 1), sdk(0)], now).push?.id).toBe("pm");
  });
  it("a followed 8% move beats an opportunity a week out and an SDK major days old", () => {
    expect(rank(all, [move("pm", 8), opp("op", ["Video", "Design"], 150, 30), sdk(72)], now).push?.id).toBe("pm");
  });
  it("opportunity push rules are unchanged: one skill with no deadline never pushes on its own", () => {
    expect(rank(all, [opp("op", ["Video"], undefined, 0)], now).push).toBeUndefined();
    expect(rank(all, [opp("op", ["Video", "Design"], undefined, 1)], now).push?.id).toBe("op");
  });
});

describe("codex ranker r1 F4: web finds are in the feed, labelled, never pushed", () => {
  // Shaped exactly as discovery.ts writes a verified web find: no requirements.
  const web: Event = { id: "web1", type: "opportunity", observedAt: ago(0), deadline: ahead(3), subject: {}, evidence: { source: "web", url: "https://example.org/hack", listingType: "hackathon", title: "Web Hack", deadlineQuote: "closes December 11", foundBy: "model" } };
  it("appears in the feed with a plain label and never pushes", () => {
    const r = rank(base, [web], now);
    expect(r.feed.map((e) => e.id)).toEqual(["web1"]);
    expect(r.push).toBeUndefined();
    expect(r.reasons.web1![0]).toBe("Found on the web; not matched to your skills.");
  });
  it("sorts after personalised events and is explained as a runner-up", () => {
    const r = rank(all, [web, move("pm", 10)], now);
    expect(r.feed.map((e) => e.id)).toEqual(["pm", "web1"]);
    expect(r.runnerUp).toBe('"Web Hack" was found on the web and is not matched to your skills, so it stayed in your feed.');
  });
});

describe("rk4 follow-ups", () => {
  it("holdings under two spellings count the largest, in either key order", () => {
    const e: Event = { id: "pm", type: "price_move", observedAt: ago(0), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 9 } };
    const u1 = { ...base, followedTokens: ["JUP"], holdings: { JUP: 0, jup: 5000 } };
    const u2 = { ...base, followedTokens: ["JUP"], holdings: { jup: 5000, JUP: 0 } };
    expect(JSON.stringify(rank(u1, [e], now))).toBe(JSON.stringify(rank(u2, [e], now)));
    expect(rank(u1, [e], now).reasons.pm!.join(" ")).toContain("You hold JUP");
  });
  it("a pool-only withdrawal with no token reads 'this pool', never 'the this pool pool'", () => {
    const e: Event = { id: "lw", type: "liquidity_withdrawal", observedAt: ago(0), subject: { pool: "p1" }, evidence: { source: "coingecko", amountUsd: 50_000 } };
    const text = rank({ ...base, followedPools: ["p1"] }, [e], now).reasons.lw!.join(" ");
    expect(text).toContain("withdrawn from this pool");
    expect(text).not.toContain("this pool pool");
  });
});
