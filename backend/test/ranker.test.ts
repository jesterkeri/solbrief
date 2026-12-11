import { describe, expect, it } from "vitest";
import { rank, PRICE_MOVE_MIN_PCT, WITHDRAWAL_MIN_USD, EXPOSURE_MAX_POINTS, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// All events below are CONSTRUCTED TEST INPUTS shaped like collector output. They are not recorded
// real data; the real demo batch is recorded separately.
const now = new Date("2026-12-10T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();

const bonk = (pct = 14): Event => ({ id: "pm-bonk", type: "price_move", observedAt: ago(1), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: pct } });
const jup = (amountUsd = 120_000): Event => ({ id: "lw-jup", type: "liquidity_withdrawal", observedAt: ago(1), subject: { token: "JUP", pool: "jup-pool" }, evidence: { source: "coingecko", amountUsd, txSignature: "sig" } });
const opp = (over: Partial<Event> = {}): Event => ({
  id: "op-video", type: "opportunity", observedAt: ago(2), deadline: ahead(24), subject: { listingSlug: "video" },
  evidence: { source: "superteam", title: "Video explainer", listingType: "bounty" },
  requirements: { skills: ["Video"], region: ["Nigeria"] }, ...over,
});
const sdk = (major = 3): Event => ({ id: "sdk-kit", type: "sdk_major", observedAt: ago(3), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", version: `${major}.0.0`, major } });
const batch = () => [bonk(), jup(), opp(), sdk()];

const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], remoteOk: false, declaredPackages: {}, pushedEventIds: [] };
const creator: UserProfile = { ...base, skills: ["video"], region: "Nigeria" };
const farmer: UserProfile = { ...base, followedTokens: ["JUP"], followedPools: ["jup-pool"], holdings: { BONK: 1000 } };
const developer: UserProfile = { ...base, declaredPackages: { "@solana/kit": 2 } };

describe("demo profiles on the four-event batch", () => {
  it("creator gets the opportunity push", () => {
    const r = rank(creator, batch(), now);
    expect(r.push?.id).toBe("op-video");
    expect(r.feed.map((e) => e.id)).toEqual(["op-video"]);
    expect(r.reasons["op-video"]!.join(" ")).toContain("matches your skills");
  });
  it("farmer gets the withdrawal push; BONK stays in the feed with a runner-up line", () => {
    const r = rank(farmer, batch(), now);
    expect(r.push?.id).toBe("lw-jup");
    expect(r.feed.map((e) => e.id)).toEqual(["lw-jup", "pm-bonk"]);
    expect(r.runnerUp).toContain("BONK");
    expect(r.runnerUp).toContain("do not follow");
  });
  it("developer has the SDK card on top", () => {
    const r = rank(developer, batch(), now);
    expect(r.feed[0]!.id).toBe("sdk-kit");
    expect(r.push?.id).toBe("sdk-kit");
  });
  it("reasons and runner-up never show raw scores or the words job or bounty", () => {
    for (const u of [creator, farmer, developer]) {
      const r = rank(u, batch(), now);
      const text = JSON.stringify([r.reasons, r.runnerUp]);
      expect(text).not.toMatch(/score|points|\bjobs?\b|bount/i);
      expect(text).not.toContain("—");
    }
  });
});

describe("quiet window, dedupe, push rules", () => {
  it("sends nothing when no event qualifies", () => {
    const r = rank(base, batch(), now);
    expect(r.push).toBeUndefined();
    expect(r.feed).toEqual([]);
  });
  it("sends nothing when the only qualifying event does not clear the bar", () => {
    const r = rank(creator, [opp({ deadline: undefined, observedAt: ago(23) })], now);
    expect(r.push).toBeUndefined();
    expect(r.feed.length).toBe(1);
  });
  it("never pushes an event already pushed, but keeps it in the feed", () => {
    const r = rank({ ...farmer, pushedEventIds: ["lw-jup"] }, batch(), now);
    expect(r.push).toBeUndefined();
    expect(r.feed[0]!.id).toBe("lw-jup");
  });
  it("pushes only one event even when several clear the bar", () => {
    const r = rank({ ...creator, ...developer, skills: ["video"], region: "Nigeria" }, batch(), now);
    expect(r.push).toBeDefined();
    expect(r.feed.length).toBe(2);
  });
});

describe("exposure cap", () => {
  it("a huge holding alone never pushes", () => {
    const whale = { ...base, holdings: { BONK: 1e9 } };
    const r = rank(whale, [bonk(40)], now);
    expect(r.feed.length).toBe(1);
    expect(r.push).toBeUndefined();
  });
  it("holding more adds nothing beyond the cap when the token is followed", () => {
    const at = (usd: number) => rank({ ...base, followedTokens: ["BONK"], holdings: { BONK: usd } }, [bonk(), jup()], now);
    expect(EXPOSURE_MAX_POINTS).toBeGreaterThan(0);
    expect(at(1e6).feed.map((e) => e.id)).toEqual(at(1000).feed.map((e) => e.id));
  });
});

describe("threshold edges", () => {
  const followsBonk = { ...base, followedTokens: ["BONK"] };
  it("price move at the threshold qualifies, just under does not; falls count", () => {
    expect(rank(followsBonk, [bonk(PRICE_MOVE_MIN_PCT)], now).feed.length).toBe(1);
    expect(rank(followsBonk, [bonk(PRICE_MOVE_MIN_PCT - 0.01)], now).feed.length).toBe(0);
    expect(rank(followsBonk, [bonk(-PRICE_MOVE_MIN_PCT)], now).feed.length).toBe(1);
    expect(rank(followsBonk, [{ ...bonk(), evidence: { source: "coingecko" } }], now).feed.length).toBe(0);
  });
  it("withdrawal at the USD floor qualifies, just under does not", () => {
    expect(rank(farmer, [jup(WITHDRAWAL_MIN_USD)], now).feed.length).toBe(1);
    expect(rank(farmer, [jup(WITHDRAWAL_MIN_USD - 1)], now).feed.length).toBe(0);
  });
  it("a pool follow alone qualifies a withdrawal", () => {
    expect(rank({ ...base, followedPools: ["jup-pool"] }, [jup()], now).push?.id).toBe("lw-jup");
  });
  it("opportunity needs a skill match", () => {
    expect(rank({ ...creator, skills: ["rust"] }, [opp()], now).feed).toEqual([]);
    expect(rank(creator, [opp({ requirements: { region: ["Nigeria"] } })], now).feed).toEqual([]);
  });
  it("opportunity needs the region or a remote match", () => {
    expect(rank({ ...creator, region: "Kenya" }, [opp()], now).feed).toEqual([]);
    const remote = opp({ requirements: { skills: ["Video"], region: ["Nigeria"], remote: true } });
    expect(rank({ ...creator, region: "Kenya", remoteOk: true }, [remote], now).push?.id).toBe("op-video");
    expect(rank({ ...creator, region: "Kenya", remoteOk: false }, [remote], now).feed).toEqual([]);
    expect(rank({ ...creator, region: "Kenya" }, [opp({ requirements: { skills: ["Video"], region: ["Global"] } })], now).push?.id).toBe("op-video");
  });
  it("an opportunity past its deadline is dropped, and a closer deadline scores higher", () => {
    expect(rank(creator, [opp({ deadline: ago(1) })], now).feed).toEqual([]);
    expect(rank(creator, [opp({ deadline: now.toISOString() })], now).feed).toEqual([]);
    const near = opp({ id: "near", deadline: ahead(12) });
    const far = opp({ id: "far", deadline: ahead(120) });
    expect(rank(creator, [far, near], now).feed[0]!.id).toBe("near");
  });
  it("SDK card only for a declared package with a newer major", () => {
    expect(rank(developer, [sdk(2)], now).feed).toEqual([]);
    expect(rank({ ...base, declaredPackages: { "@solana/web3.js": 1 } }, [sdk()], now).feed).toEqual([]);
    expect(rank(base, [sdk()], now).feed).toEqual([]);
  });
  it("is pure: same input, same output, input not mutated", () => {
    const ev = batch();
    const copy = JSON.stringify(ev);
    expect(rank(farmer, ev, now)).toEqual(rank(farmer, ev, now));
    expect(JSON.stringify(ev)).toBe(copy);
  });
});
