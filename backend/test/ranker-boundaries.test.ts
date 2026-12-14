import { describe, expect, it } from "vitest";
import { CLOCK_SKEW_MS, rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Boundaries no other test pinned (adversary rk10 mutation gaps): the 48-hour push age, the 5-minute
// clock skew and the 120-character eligibility cut, each at the limit and just past it.
const now = new Date("2026-12-11T12:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
const H = 3_600_000;
const base: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };
const move = (observedAt: string): Event => ({ id: "pm", type: "price_move", observedAt, subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 60 } });
const quote = (eligibility: string) => {
  const e: Event = { id: "op", type: "opportunity", observedAt: at(-H), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video"], region: ["Global"], eligibility } };
  return /the listing asks: "([\s\S]*)"/.exec(rank(base, [e], now).reasons.op!.join(" "))![1];
};

describe("ranker boundaries", () => {
  it("a market event exactly 48 hours old may push; one a millisecond older may not", () => {
    expect(rank(base, [move(at(-48 * H))], now).push?.id).toBe("pm");
    const r = rank(base, [move(at(-48 * H - 1))], now);
    expect(r.push).toBeUndefined();
    expect(r.feed.map((e) => e.id)).toEqual(["pm"]);
  });
  it("an SDK major exactly 7 days old may push; one a millisecond older may not", () => {
    const sdk = (observedAt: string): Event => ({ id: "sdk", type: "sdk_major", observedAt, subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 3 } });
    const dev = { ...base, declaredPackages: { "@solana/kit": 2 } };
    expect(rank(dev, [sdk(at(-168 * H))], now).push?.id).toBe("sdk");
    expect(rank(dev, [sdk(at(-168 * H - 1))], now).push).toBeUndefined();
  });
  it("an event exactly 5 minutes ahead of now is ranked; one a millisecond later is not", () => {
    expect(rank(base, [move(at(CLOCK_SKEW_MS))], now).feed).toHaveLength(1);
    expect(rank(base, [move(at(CLOCK_SKEW_MS + 1))], now).feed).toHaveLength(0);
  });
  it("eligibility of exactly 120 characters is quoted whole; 121 is cut to 119 and an ellipsis", () => {
    expect(quote("e".repeat(120))).toBe("e".repeat(120));
    expect(quote("e".repeat(121))).toBe("e".repeat(119) + "…");
  });
});
