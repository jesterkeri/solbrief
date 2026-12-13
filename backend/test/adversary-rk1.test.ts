import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Adversary pass rk1. CONSTRUCTED inputs shaped like collector output (src/collectors/*.ts).
const now = new Date("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const bonk = (pct = 14, over: Partial<Event> = {}): Event => ({ id: "pm-bonk", type: "price_move", observedAt: ago(1), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: pct }, ...over });
const jup = (amountUsd = 120_000): Event => ({ id: "lw-jup", type: "liquidity_withdrawal", observedAt: ago(1), subject: { token: "JUP", pool: "jup-pool" }, evidence: { source: "coingecko", amountUsd, txSignature: "sig" } });
const opp = (over: Partial<Event> = {}): Event => ({
  id: "op-video", type: "opportunity", observedAt: ago(2), deadline: ahead(24), subject: { listingSlug: "video" },
  evidence: { source: "superteam", title: "Video explainer", listingType: "bounty" },
  requirements: { skills: ["Video"], region: ["Nigeria"] }, ...over,
});
const sdk = (pkg = "@solana/kit", major = 3): Event => ({ id: "sdk-" + pkg, type: "sdk_major", observedAt: ago(3), subject: { pkg }, evidence: { source: "npm", version: `${major}.0.0`, major } });
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };
const creator: UserProfile = { ...base, skills: ["video"], region: "Nigeria" };

describe("adversary rk1", () => {
  // Renamed after adversary rk10: the held event scores lower here, so this checks only that the push
  // leads the feed; "followed before held-only" is pinned by adversary-rk9 and codex-ranker-r2 F1.
  it("with a held-only token present, the pushed event leads the feed", () => {
    const r = rank({ ...creator, holdings: { BONK: 5000 } }, [bonk(40), opp()], now);
    expect(r.push?.id).toBe("op-video");
    expect(r.feed[0]!.id).toBe("op-video");
  });

  it("a deadline-less opportunity with many matching skills and a fresh listing can win a push", () => {
    const e = opp({ deadline: undefined, observedAt: now.toISOString(), requirements: { skills: ["Video", "Design", "Writing", "Rust", "Content"], region: ["Nigeria"] } });
    const r = rank({ ...creator, skills: ["video", "design", "writing", "rust", "content"] }, [e], now);
    expect(r.push?.id).toBe("op-video");
  });

  it("NaN evidence never qualifies and never reaches output", () => {
    const f = { ...base, followedTokens: ["BONK", "JUP"] };
    const r = rank(f, [bonk(NaN), { ...jup(), evidence: { source: "coingecko", amountUsd: NaN } }], now);
    expect(r.feed).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/NaN/);
  });

  it("the same event twice is listed once and is never its own runner-up", () => {
    const r = rank(creator, [opp(), opp()], now);
    expect(r.feed.length).toBe(1);
    expect(r.runnerUp).toBeUndefined();
  });

  it("an undeclared package named like an Object.prototype key never makes an SDK card", () => {
    const r = rank({ ...base, declaredPackages: { "@solana/kit": 2 } }, [sdk("constructor", 3)], now);
    expect(r.feed).toEqual([]);
  });

  it("does not claim 'your region' for a user who has no region", () => {
    const r = rank({ ...base, skills: ["video"] }, [opp({ requirements: { skills: ["Video"] } })], now);
    expect(r.reasons["op-video"]!.join(" ")).not.toContain("your region");
  });

  it("regression: exposure above the cap cannot reorder two followed events", () => {
    // BONK at the cap (72.5) is still below JUP (74.6); an uncapped holding would flip them.
    const at = (usd: number) => rank({ ...base, followedTokens: ["BONK", "JUP"], holdings: { BONK: usd } }, [bonk(8, { observedAt: ago(12) }), jup()], now).feed.map((e) => e.id);
    expect(at(1000)).toEqual(["lw-jup", "pm-bonk"]);
    expect(at(1e9)).toEqual(at(1000));
  });
});
