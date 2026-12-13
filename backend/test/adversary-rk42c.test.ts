import { describe, expect, it } from "vitest";
import { parsePriceMoves } from "../src/collectors/prices";
import { eventId } from "../src/id";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Adversary pass rk42c. Contract: "A pushed event is never pushed again" (brief owner decisions) and the
// rk41 rule that the same reading is the same event, under the real-world condition "state left in the
// database by an earlier version". The earlier build keyed a price event's id by the 6h window of the
// FETCH time (git show 5ab4d76:backend/src/collectors/prices.ts), so a reading taken before a window
// boundary and fetched after it is stored under that earlier id. Payload shape as in test/adversary-rk41.
describe("rk42c a reading stored and pushed by the previous build is not pushed again after the deploy", () => {
  it("the same reading re-fetched by the new build does not push the user a second time", async () => {
    const updated = Date.parse("2026-12-13T05:50:00Z") / 1000;
    const payload = { bonk: { usd: 0.00002, usd_24h_change: 12, last_updated_at: updated } };
    // What the previous build stored when it ran at 06:10 (fetch window 06:00): same reading, old id.
    const [fresh] = await parsePriceMoves(payload, new Date("2026-12-13T06:20:00Z"));
    const oldWindow = "2026-12-13T06:00:00.000Z";
    const stored: Event = { ...fresh!, id: await eventId("pm", "bonk", oldWindow, 3), evidence: { ...fresh!.evidence, windowStart: oldWindow } };
    expect(stored.id).not.toBe(fresh!.id);
    expect(stored.observedAt).toBe(fresh!.observedAt);
    const user: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [stored.id] };
    // The new build, same stale reading, still inside the 48 hour push limit.
    const r = rank(user, [stored, fresh!], new Date("2026-12-13T06:30:00Z"));
    expect(r.push).toBeUndefined();
  });
});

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
