import { describe, expect, it } from "vitest";
import { pushHolds, rank } from "../src/ranker";
import type { Event } from "../src/types";

// pushCheckTimes promises: if rank()'s push is the same event at both ends and at every returned time, it
// is that event at every instant between. An opportunity's score is not tied to its bar at a change point:
// it falls through OPP_PUSH_BAR (63) mid-piece, so it is the push for a while (it beats the price move,
// whose score falls faster) and is below the bar again at the end. Nothing is returned for it, and the
// push is X at both ends and at every returned time, yet Y is the push for about 80 minutes between.
const H = 3_600_000;
const T = Date.parse("2026-12-13T12:00:00.000Z");
const at = (ms: number) => new Date(ms).toISOString();
const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "Design"], declaredPackages: {}, pushedEventIds: [] as string[] };

// Ported to pushHolds (Codex push r9 F1, disclosed): pushCheckTimes and its ranking under a cap were
// replaced by an exact check that `id` is the push at every millisecond; the scenario is unchanged.
describe("pushHolds with a bar crossing inside the window (rk57c)", () => {
  it("X at both ends and at every returned time means X at every instant between", () => {
    const X: Event = { id: "X", type: "price_move", observedAt: at(T), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8.5 } };
    const Y: Event = { id: "Y", type: "opportunity", observedAt: at(T - 11 * H), deadline: at(T + 60 * H), subject: { listingSlug: "Y" },
      evidence: { source: "superteam", title: "Y" }, requirements: { skills: ["Rust", "Design"], region: ["Global"] } };
    const events = [X, Y];
    const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
    const to = T + 3 * H;
    const holds = pushHolds(u as never, events, "X", T, to);
    expect(push(T)).toBe("X");
    expect(push(to)).toBe("X");
    const seq: (string | undefined)[] = [];
    for (let t = T; t <= to; t += 60_000) if (seq[seq.length - 1] !== push(t)) seq.push(push(t));
    // Restated with the fix (disclosed): as written the test asserted X at every returned time AND X at
    // every minute, which no code can meet, since rank() really runs X, Y, X here. The guarantee is an
    // implication: X at both ends and at every returned time implies X throughout. So: if every returned
    // time gives X, the hour must be all X; and, since it is not, some returned time must show the change.
    if (holds) expect(seq).toEqual(["X"]);
    expect(seq).toEqual(["X", "Y", "X"]);
    expect(holds).toBe(false);
  });
});
