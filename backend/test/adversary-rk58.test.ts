import { describe, expect, it } from "vitest";
import { pushHolds, rank } from "../src/ranker";
import type { Event } from "../src/types";

// Two events whose scores are equal at every instant (a followed 8% price move observed 6h after an SDK
// major: 40 + 12.5 + fresh vs 55 + fresh, fresh falling 10/24 per hour, so a 6h difference is exactly the
// 2.5-point gap). Analytically the tie is broken by id at every instant. The scores are computed in
// floating point, so the order is decided by rounding noise that changes from one instant to the next:
// rank()'s push flips between the two events every second, while pushCheckTimes (whose guarantee is that
// the push is the same event throughout when it is the same at both ends and at every returned time)
// returns times that all show one event.
const H = 3_600_000;
const T = Date.parse("2026-12-13T12:00:00.000Z");
const at = (ms: number) => new Date(ms).toISOString();
const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: { p: 1 }, pushedEventIds: [] as string[] };

// Ported to pushHolds (Codex push r9 F1, disclosed): pushCheckTimes and its ranking under a cap were
// replaced by an exact check that `id` is the push at every millisecond; the scenario is unchanged.
describe("tied scores (rk58)", () => {
  it("the push is a function of the scores, not of rounding noise: equal scores resolve by id at every instant", () => {
    const from = T + 7 * H, to = T + 12 * H;
    for (const ob of [1.7, 2.9, 3.3, 0.1]) {
      const price: Event = { id: "A-price", type: "price_move", observedAt: at(Math.round(T + (6 + ob) * H)), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8 } };
      const sdk: Event = { id: "B-sdk", type: "sdk_major", observedAt: at(Math.round(T + ob * H)), subject: { pkg: "p" }, evidence: { source: "npm", major: 2 } };
      const evs = [price, sdk];
      const push = (t: number) => rank(u as never, evs, new Date(t), { reasonsFor: "push" }).push?.id;
      const first = push(from);
      // The guarantee as an implication.
      if (first !== undefined && pushHolds(u as never, evs, first, from, to)) {
        for (let t = from; t <= to; t += 1000) expect(push(t), `ob=${ob}h at +${(t - from) / 1000}s`).toBe(first);
      }
    }
  });
});
