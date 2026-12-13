import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Constructed inputs reproducing Codex ranker r3's finding: a same-id copy with an unreadable or future
// time must not displace a valid copy, and the result must not depend on input order.
const base: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };
const move = (observedAt: string, pctMove = 10): Event => ({ id: "same", type: "price_move", observedAt, subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove } });
const orders = <T>(xs: T[]): T[][] => xs.length <= 1 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]));

describe("codex ranker r3: duplicates are resolved among readable, known events only", () => {
  it("a future copy of an id does not suppress the copy that existed at replay time", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    for (const evs of orders([move("2026-12-11T11:00:00Z"), move("2026-12-11T13:00:00Z", 20)])) {
      const r = rank(base, evs, now);
      expect(r.push?.observedAt).toBe("2026-12-11T11:00:00Z");
      expect(r.feed).toHaveLength(1);
    }
  });
  it("an unreadable copy never wins, and every input order gives the same result", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const evs = [move("2026-12-10T01:00:00+14:00"), move("2026-12-09T12:00:00-12:00"), move("2026-12-09~")];
    const results = orders(evs).map((o) => JSON.stringify(rank(base, o, now)));
    expect(new Set(results).size).toBe(1);
    // +14:00 01:00 is 2026-12-09T11:00Z; -12:00 12:00 is 2026-12-10T00:00Z, the later valid copy.
    expect(rank(base, evs, now).push?.observedAt).toBe("2026-12-09T12:00:00-12:00");
  });
  it("an id whose every copy is unreadable or future is simply absent", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    const r = rank(base, [move("bad"), move("2026-12-11T13:00:00Z")], now);
    expect(r.feed).toEqual([]);
    expect(r.push).toBeUndefined();
  });
});
