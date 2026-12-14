import { describe, expect, it } from "vitest";
import { pushHolds, rank } from "../src/ranker";
import type { Event } from "../src/types";

const H = 3_600_000, T = Date.parse("2026-12-13T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "Design", "Go"], declaredPackages: {}, pushedEventIds: [] as string[] };
const opp = (id: string, observed: number, deadline: number, skills: string[]): Event => ({
  id, type: "opportunity", observedAt: iso(observed), deadline: iso(deadline), subject: { listingSlug: id },
  evidence: { source: "superteam", title: id }, requirements: { skills, region: ["Global"] } });

// Adversary rk59c. Spec: rank() resolves "duplicates of one id deterministically" (the later observedAt wins once it
// is known), and pushCheckTimes promises: same push at both ends and at every returned time => same push at every
// instant between. Y (a followed price move, constant score 66.0) is the push at both ends. X is a listing whose
// score rises past Y's mid-window (rank pushes it from about +2 h); a later copy of the same id, matching no skill,
// takes its place from +2.5 h. The later copy never qualifies, so none of its change points is returned, and
// X's own points all lie outside the window.
// Ported to pushHolds (Codex push r9 F1, disclosed): pushCheckTimes and its ranking under a cap were
// replaced by an exact check that `id` is the push at every millisecond; the scenario is unchanged.
describe("rk59c pushHolds with two copies of one id", () => {
  it("same push at both ends and at every returned time means the same push throughout", () => {
    const Y: Event = { id: "Y", type: "price_move", observedAt: iso(T - 30 * H), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 14.17 } };
    const X1 = opp("X", T - 30 * H, T + 40.4 * H, ["Rust", "Design", "Go"]);
    // A later copy of the same id that matches no skill: it replaces X1 once known, and is never ranked itself.
    const X2 = opp("X", T + 2.58 * H, T + 40.4 * H, ["Cobol"]);
    const events = [Y, X1, X2];
    const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
    const from = T, to = T + 4 * H;
    const first = push(from)!;
    const holds = pushHolds(u as never, events, first, from, to);
    expect(push(to)).toBe(first);
    const wrong: number[] = [];
    for (let t = from; t <= to; t += 60_000) if (push(t) !== first) wrong.push((t - from) / 60_000);
    // Restated with the fix (disclosed): as written this asserted that every returned time gives Y AND that
    // every minute gives Y, which no code can meet, since rank() really runs Y, X, Y here. The guarantee is
    // an implication: if every returned time gives Y, every minute does; and, since some minutes give X, a
    // returned time must show it.
    if (holds) expect(wrong).toEqual([]);
    expect(wrong.length).toBeGreaterThan(0);
    expect(holds).toBe(false);
  });
});
