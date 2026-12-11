import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Adversary pass rk3. CONSTRUCTED inputs shaped like collector output (src/collectors/*.ts).
const now = new Date("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };
const bonk = (id: string, pct: number, h: number): Event => ({ id, type: "price_move", observedAt: ago(h), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: pct } });

describe("adversary rk3", () => {
  // ranker.ts says: "a fresh match on two or more skills clears the bar (handoff 4c)".
  it("a deadline-less listing published a minute ago that matches two skills pushes", () => {
    const e: Event = { id: "op-new", type: "opportunity", observedAt: ago(1 / 60), subject: { listingSlug: "x" },
      evidence: { source: "superteam", title: "T", listingType: "project" }, requirements: { skills: ["Video", "Design"], region: ["Global"] } };
    expect(rank({ ...base, skills: ["video", "design"] }, [e], now).push?.id).toBe("op-new");
  });

  // Replacement for the vacuous rk2 test: the runner-up for two same-token events names both real sizes.
  it("same-token events: runner-up names the smaller move and the bigger one", () => {
    const r = rank({ ...base, followedTokens: ["BONK"] }, [bonk("n", 30, 1), bonk("o", 10, 8)], now);
    expect(r.runnerUp).toBe("BONK's 10% rise also qualified, but BONK's 30% rise mattered more to you, so it stayed in your feed.");
  });
});

describe("adversary rk3 order independence", () => {
  it("any input order gives the same result", () => {
    const evs: Event[] = [bonk("a", 12, 1), bonk("b", 12, 1), bonk("c", 9, 5), { id: "s", type: "sdk_major", observedAt: ago(2), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 3 } }];
    const u = { ...base, followedTokens: ["BONK"], declaredPackages: { "@solana/kit": 2 } };
    const want = JSON.stringify(rank(u, evs, now));
    // Every one of the 24 orders, not a random sample (Codex ranker r1 finding 5).
    const perms = (xs: Event[]): Event[][] => xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
    const all = perms(evs);
    expect(all.length).toBe(24);
    for (const p of all) expect(JSON.stringify(rank(u, p, now))).toBe(want);
  });
});
