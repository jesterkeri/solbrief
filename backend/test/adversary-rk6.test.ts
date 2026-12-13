import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { toEvent } from "../src/collectors/superteam";
import type { Event } from "../src/types";

// Adversary pass rk6. CONSTRUCTED inputs shaped like collector output (src/collectors/*.ts).
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk6", () => {
  it("probe: eligibility cut never leaves a lone surrogate (emoji at the cut)", async () => {
    // Real Superteam requirements text often carries emoji. 118 chars then an emoji whose pair straddles index 119.
    const text = "a".repeat(118) + "\u{1F680}" + " more text after the emoji";
    const e = await toEvent({ slug: "emoji", title: "T", type: "bounty", publishedAt: ago(1), deadline: ahead(12), requirements: text, skills: [{ skills: "Video", subskills: [] }] });
    const r = rank({ ...base, skills: ["video"] }, [e], now);
    const reason = r.reasons[e.id]!.join(" ");
    expect((reason as unknown as { isWellFormed(): boolean }).isWellFormed()).toBe(true);
    // Tightened after rk19: the emoji itself survives the cut (whole() alone would also make it well formed).
    expect(reason).toContain("a".repeat(118) + "\u{1F680}\u2026");
  });

  it("an absurd SDK major (1e23) is dropped, so no exponent text is printed", async () => {
    const e: Event = { id: "s", type: "sdk_major", observedAt: ago(1), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 1e23 } };
    const r = rank({ ...base, declaredPackages: { "@solana/kit": 2 } }, [e], now);
    expect(JSON.stringify(r.reasons)).not.toMatch(/e\+\d/);
  });

  it("probe: ids that differ only by ignorable characters give an input-order-independent result", () => {
    const mk = (id: string): Event => ({ id, type: "price_move", observedAt: ago(1), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } });
    const a = mk("aa"), b = mk("a­a");
    const u = { ...base, followedTokens: ["BONK"] };
    expect(JSON.stringify(rank(u, [a, b], now))).toBe(JSON.stringify(rank(u, [b, a], now)));
  });

  it("probe: event id __proto__ keeps its reason", () => {
    const e: Event = { id: "__proto__", type: "price_move", observedAt: ago(1), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } };
    const r = rank({ ...base, followedTokens: ["BONK"] }, [e], now);
    expect(Object.keys(r.reasons)).toEqual(["__proto__"]);
  });
});
