import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Adversary pass rk2. CONSTRUCTED inputs shaped like collector output (src/collectors/*.ts).
const now = new Date("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const bonk = (pct = 14, over: Partial<Event> = {}): Event => ({ id: "pm-bonk", type: "price_move", observedAt: ago(1), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: pct }, ...over });
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };
const farmer: UserProfile = { ...base, followedTokens: ["BONK"] };

describe("adversary rk2", () => {
  it("an event dated in the future (replay clock earlier than the event) must not push", () => {
    const r = rank(farmer, [bonk(14, { observedAt: new Date(now.getTime() + 30 * 86_400_000).toISOString() })], now);
    expect(r.push).toBeUndefined();
  });

  it("a huge finite pctMove never prints Infinity or exponent text in a reason", () => {
    const r = rank(farmer, [bonk(1e308)], now);
    expect(JSON.stringify({ reasons: r.reasons, runnerUp: r.runnerUp })).not.toMatch(/Infinity|NaN|\de[+-]?\d/); // exponent text too, as the name says (rk10)
  });

  it("a user who follows a pool but not the token is not told 'You follow JUP'", () => {
    const e: Event = { id: "lw", type: "liquidity_withdrawal", observedAt: ago(1), subject: { token: "JUP", pool: "p1" }, evidence: { source: "coingecko", amountUsd: 90_000 } };
    const r = rank({ ...base, followedPools: ["p1"] }, [e], now);
    expect(r.reasons["lw"]!.join(" ")).not.toContain("You follow JUP.");
  });

  it("two events for the same token do not produce a runner-up that reads as the event itself", () => {
    // Rewritten (disclosed; adversary rk60): the old assertion forbade wording the ranker no longer writes,
    // and its two moves (30% and 10%) had different labels, so it could never fail. Two equal moves share
    // a label; the runner-up must not name it on both sides.
    const r = rank(farmer, [bonk(30, { id: "n" }), bonk(30, { id: "o", observedAt: ago(8) })], now);
    expect(r.runnerUp).toBeDefined();
    expect(r.runnerUp).not.toMatch(/^(.+) also qualified, but \1 /);
  });

  it("a listing published days ago that closes in hours still pushes (deadline proximity is the point)", () => {
    const e: Event = { id: "op", type: "opportunity", observedAt: ago(120), deadline: new Date(now.getTime() + 3 * 3_600_000).toISOString(), subject: {}, evidence: { source: "superteam", title: "T", listingType: "bounty" }, requirements: { skills: ["Video", "Design"], region: ["Global"] } };
    const r = rank({ ...base, skills: ["video", "design"] }, [e], now);
    expect(r.push?.id).toBe("op");
  });
});
