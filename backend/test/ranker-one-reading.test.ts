import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// The rule rank() and pushHolds share through present(): copies of one price reading are one event. It came
// from feat/ranker (adversary rk42c, whose test file there also covers the collector's ids); it is here
// because pushHolds must mirror the merged ranker exactly (Codex push r9 F1). These cases are copied from
// feat/ranker's adversary-rk42c.test.ts unchanged.
describe("rk42c fix: one price event per reading, in the feed and for the push", () => {
  const ev = (id: string, token: string, at: string, pct: number): Event => ({ id, type: "price_move", observedAt: at, subject: { token }, evidence: { source: "coingecko", pctMove: pct } });
  const user = (pushed: string[]): UserProfile => ({ followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: pushed });
  const now = new Date("2026-12-13T06:30:00Z");
  const a = ev("pm_b", "BONK", "2026-12-13T05:50:00.000Z", 12), b = ev("pm_a", "bonk ", "2026-12-13T05:50:00Z", 12);
  it("two copies of one reading list once, the same one in either order", () => {
    for (const evs of [[a, b], [b, a]]) {
      const r = rank(user([]), evs, now);
      expect(r.feed.map((e) => e.id)).toEqual(["pm_a"]);
      expect(r.push?.id).toBe("pm_a");
    }
  });
  it("the copy already pushed is the one kept, and it is not pushed again", () => {
    for (const evs of [[a, b], [b, a]]) {
      const r = rank(user(["pm_b"]), evs, now);
      expect(r.feed.map((e) => e.id)).toEqual(["pm_b"]);
      expect(r.push).toBeUndefined();
    }
  });
  it("another reading time or another move is another event", () => {
    const r = rank(user([]), [a, ev("pm_c", "BONK", "2026-12-13T05:51:00Z", 12), ev("pm_d", "BONK", "2026-12-13T05:50:00Z", 16)], now);
    expect(r.feed.map((e) => e.id).sort()).toEqual(["pm_b", "pm_c", "pm_d"]);
  });
});
