import { describe, expect, it } from "vitest";
import { pushHolds, rank } from "../src/ranker";
import type { Event } from "../src/types";

// pushCheckTimes promises: if rank()'s push is the same event at both ends and at every returned time, it
// is that event at every instant between. Two opportunities whose scores are equal in exact arithmetic at
// every instant (E is older by 14.4 h, so its freshness is 6 points lower; its deadline is 43.2 h nearer,
// so its deadline points are 6 higher; both slopes are the same) are a tie, which rank() resolves by id.
// Floating point rounds the two sums differently, so which one is "higher" flips from millisecond to
// millisecond. Nothing is returned for the interval (no change point lies in it), the push is "a" at both
// ends, and yet it is "b" at many instants between.
const H = 3_600_000;
const T = Date.parse("2026-12-13T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const u = { followedTokens: [], followedPools: [], holdings: {}, skills: ["Rust", "Design"], declaredPackages: {}, pushedEventIds: [] as string[] };
const opp = (id: string, observed: number, deadline: number): Event => ({
  id, type: "opportunity", observedAt: iso(observed), deadline: iso(deadline), subject: { listingSlug: id },
  evidence: { source: "superteam", title: id }, requirements: { skills: ["Rust", "Design"], region: [] },
});

// Ported to pushHolds (Codex push r9 F1, disclosed): pushCheckTimes and its ranking under a cap were
// replaced by an exact check that `id` is the push at every millisecond; the scenario is unchanged.
describe("pushHolds, equal scores (rk58c)", () => {
  it("a at both ends and at every returned time means a at every instant between", () => {
    const events = [opp("a", T - 15.6 * H, T + 30 * H), opp("b", T - 1.2 * H, T + 73.2 * H)];
    const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
    const to = T + 3 * H;
    expect(push(T)).toBe("a");
    expect(push(to)).toBe("a");
    expect(pushHolds(u as never, events, "a", T, to)).toBe(true);
    const wrong: number[] = [];
    for (let t = T; t < T + 2000; t++) if (push(t) !== "a") wrong.push(t - T);
    expect(wrong).toEqual([]);
  });
});

// Added with the fix (rk58c's unproven suspicion): fractional or infinite times are refused, not looped on.
it("pushHolds refuses times that are not whole milliseconds, or from after to", async () => {
  const { pushHolds } = await import("../src/ranker");
  const u = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] as string[] };
  for (const [a, b] of [[0, Infinity], [0.5, 10], [0, 2.5], [NaN, 10], [10, 0]]) expect(() => pushHolds(u as never, [], "x", a!, b!)).toThrow(RangeError);
  expect(pushHolds(u as never, [], "x", 0, 10)).toBe(false);
});
