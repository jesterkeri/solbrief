import { describe, expect, it } from "vitest";
import { parsePriceMoves } from "../src/collectors/prices";
import { rank, type UserProfile } from "../src/ranker";

// Adversary pass rk35. Constructed CoinGecko /simple/price answer (shape from test/fixtures/cg_simple_price.docs_example.json).
const user: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk35 prices", () => {
  it("a price reading stamped an hour in the future is ignored, not restamped as observed now and pushed", async () => {
    const now = new Date();
    const json = { bonk: { usd: 0.00002, usd_24h_change: 12, last_updated_at: Math.floor(now.getTime() / 1000) + 3600 } };
    const events = await parsePriceMoves(json, now);
    const r = rank(user, events, now);
    expect(r.push).toBeUndefined(); // spec: an event observed more than 5 minutes in the future is ignored
    expect(r.feed).toEqual([]);
  });
});
