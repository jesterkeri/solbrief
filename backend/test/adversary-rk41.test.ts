import { describe, expect, it } from "vitest";
import { parsePriceMoves } from "../src/collectors/prices";
import { rank, type UserProfile } from "../src/ranker";

// Adversary rk41. CoinGecko answers the same stale reading (same last_updated_at, price and move) on two
// runs in different 6-hour windows. Payload constructed with the repo's own parser shape
// ({ "<coingeckoId>": { usd, usd_24h_change, last_updated_at } }), see test/fixtures/cg_simple_price.
describe("rk41 a pushed observation is not pushed again under a new id", () => {
  it("the same reading seen in the next window does not push the user a second time", async () => {
    const updated = Date.parse("2026-12-13T05:00:00Z") / 1000;
    const payload = { bonk: { usd: 0.00002, usd_24h_change: 12, last_updated_at: updated } };
    const run1 = await parsePriceMoves(payload, new Date("2026-12-13T05:30:00Z"));
    const run2 = await parsePriceMoves(payload, new Date("2026-12-13T06:30:00Z"));
    expect(run1).toHaveLength(1);
    expect(run2).toHaveLength(1);
    expect(run2[0]!.observedAt).toBe(run1[0]!.observedAt);
    const user: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };
    const first = rank(user, run1, new Date("2026-12-13T05:31:00Z"));
    expect(first.push?.id).toBe(run1[0]!.id);
    // The user was pushed run1's event. The store holds both rows (distinct ids); the next ranking sees both.
    const second = rank({ ...user, pushedEventIds: [run1[0]!.id] }, [...run1, ...run2], new Date("2026-12-13T06:31:00Z"));
    expect(second.push).toBeUndefined();
  });
});
