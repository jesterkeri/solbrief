import { describe, expect, it } from "vitest";
import { parsePriceMoves } from "../src/collectors/prices";
import { PRICE_TOKENS, STARTER_TOKENS } from "../src/config";
import { buildUpstream } from "../src/proxy";
import { rank } from "../src/ranker";

// The reply of CoinGecko /simple/price for the added tokens, read 2026-12-15 10:36 UTC.
const REPLY = {
  dogwifcoin: { usd: 0.105209, usd_24h_change: -6.850373888998952, last_updated_at: 1797330972 },
  "pyth-network": { usd: 0.03963737, usd_24h_change: -5.175532268964372, last_updated_at: 1797330972 },
  "jito-governance-token": { usd: 0.151362, usd_24h_change: -3.801822292101922, last_updated_at: 1797330960 },
  raydium: { usd: 1.051, usd_24h_change: -4.934928794474317, last_updated_at: 1797330960 },
  "pudgy-penguins": { usd: 0.00303169, usd_24h_change: -5.298900435546977, last_updated_at: 1797330960 },
  orca: { usd: 0.932439, usd_24h_change: -5.082437612629199, last_updated_at: 1797330960 },
  "render-token": { usd: 0.983143, usd_24h_change: -7.525345842125435, last_updated_at: 1797330960 },
  helium: { usd: 0.172097, usd_24h_change: -5.420016104984969, last_updated_at: 1797330972 },
  seeker: { usd: 0.00834152, usd_24h_change: -0.28884758761001955, last_updated_at: 1797330960 },
};
const NOW = new Date("2026-12-15T10:37:00.000Z");

describe("tokens watched for price only", () => {
  it("each symbol, id and mint is used once", () => {
    for (const k of ["symbol", "coingeckoId", "mint"] as const) expect(new Set(PRICE_TOKENS.map((t) => t[k])).size).toBe(PRICE_TOKENS.length);
  });

  it("a real reply becomes one price event per added token", async () => {
    const events = await parsePriceMoves(REPLY, NOW);
    const pooled = STARTER_TOKENS.map((t) => t.symbol);
    expect(events.map((e) => e.subject.token).sort()).toEqual(PRICE_TOKENS.map((t) => t.symbol).filter((s) => !pooled.includes(s)).sort());
  });

  it("a big move of a followed one is picked", async () => {
    const events = await parsePriceMoves({ ...REPLY, seeker: { ...REPLY.seeker, usd_24h_change: 21 } }, NOW);
    const user = { followedTokens: ["SKR"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] };
    expect(rank(user, events, NOW).push?.subject.token).toBe("SKR");
  });

  it("the price route answers for all of them at once, the pool routes only for tracked pools", () => {
    const ids = PRICE_TOKENS.map((t) => t.coingeckoId);
    expect(buildUpstream("price", new URLSearchParams({ ids: ids.join(",") })).params.ids).toBe([...ids].sort().join(","));
    expect(() => buildUpstream("price", new URLSearchParams({ ids: "dogecoin" }))).toThrow();
    for (const pool of ["", "undefined"]) expect(() => buildUpstream("pool", new URLSearchParams({ pool }))).toThrow();
  });
});
