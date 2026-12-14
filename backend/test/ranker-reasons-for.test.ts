import { describe, expect, it } from "vitest";
import { rank } from "../src/ranker";
import type { Event } from "../src/types";

// rank(..., { reasonsFor: "push" }) (the push sender, adversary ps16) must pick the same push and feed as the
// default, with the push's own reasons unchanged, and never build the other events' reasons.
const now = new Date("2026-12-13T12:00:00Z");
const H = 3_600_000;
const at = (h: number) => new Date(now.getTime() - h * H).toISOString();
const user = { followedTokens: ["JUP", "BONK"], followedPools: [], holdings: { SOL: 500 }, skills: ["rust", "design"], declaredPackages: { "@solana/kit": 2 }, region: "Germany", pushedEventIds: ["p1"] };
// mulberry32: every bit is usable, unlike the low bits of the LCG this test first used (Codex push r8 noted
// it produced no opportunity or SDK events at all).
let seed = 7;
const rnd = (n: number) => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (((t ^ (t >>> 14)) >>> 0) % n);
};
const make = (i: number): Event => {
  const k = rnd(4);
  if (k === 0) return { id: `p${i}`, type: "price_move", observedAt: at(rnd(60)), subject: { token: ["JUP", "BONK", "SOL"][rnd(3)]! }, evidence: { source: "coingecko", pctMove: rnd(40) - 20 } };
  if (k === 1) return { id: `w${i}`, type: "liquidity_withdrawal", observedAt: at(rnd(60)), subject: { token: "JUP" }, evidence: { source: "coingecko", amountUsd: 10_000 + rnd(100_000) } };
  if (k === 2) return { id: `s${i}`, type: "sdk_major", observedAt: at(rnd(200)), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 2 + rnd(3) } };
  return { id: `o${i}`, type: "opportunity", observedAt: at(rnd(100)), subject: { listingSlug: `l${i}` }, deadline: new Date(now.getTime() + rnd(200) * H).toISOString(),
    evidence: { source: rnd(5) ? "superteam" : "web", title: `Listing ${i}` }, requirements: { skills: [["Rust"], ["Design", "Rust"], ["Go"]][rnd(3)]!, region: [[], ["Global"], ["Germany"], ["India"]][rnd(4)]!, ...(rnd(2) ? { eligibility: "Applicants must ship a demo. ".repeat(1 + rnd(12)) } : {}) } } as Event;
};

describe("rank reasonsFor push", () => {
  it("same push, feed and push reasons as the default over 500 random sets; only the push is explained", () => {
    const kinds: Record<string, number> = {}, pushedKinds: Record<string, number> = {};
    for (let round = 0; round < 500; round++) {
      const events = Array.from({ length: 1 + rnd(30) }, (_, i) => make(i));
      for (const e of events) kinds[e.type] = (kinds[e.type] ?? 0) + 1;
      const all = rank(user as never, events, now);
      const one = rank(user as never, events, now, { reasonsFor: "push" });
      expect(one.push?.id).toBe(all.push?.id);
      expect(one.feed.map((e) => e.id)).toEqual(all.feed.map((e) => e.id));
      expect(Object.keys(one.reasons)).toEqual(all.push ? [all.push.id] : []);
      if (all.push) expect(one.reasons[all.push.id]).toEqual(all.reasons[all.push.id]);
      expect(one.runnerUp).toBeUndefined();
      if (all.push) pushedKinds[all.push.type] = (pushedKinds[all.push.type] ?? 0) + 1;
    }
    // Every kind is generated, and every kind is pushed in some set, so each kind's push reasons are compared.
    for (const k of ["price_move", "liquidity_withdrawal", "sdk_major", "opportunity"]) {
      expect(kinds[k] ?? 0).toBeGreaterThan(100);
      expect(pushedKinds[k] ?? 0).toBeGreaterThan(5);
    }
  });
  it("only the push's eligibility text is segmented", () => {
    const proto = Intl.Segmenter.prototype as unknown as { segment: (s: string) => unknown };
    const orig = proto.segment;
    let n = 0;
    proto.segment = function (this: Intl.Segmenter, s: string) { n++; return orig.call(this, s); };
    try {
      const events = Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, type: "opportunity", observedAt: at(1), subject: { listingSlug: `l${i}` }, deadline: new Date(now.getTime() + (10 + i) * H).toISOString(),
        evidence: { source: "superteam", title: `Listing ${i}` }, requirements: { skills: ["Rust"], region: ["Global"], eligibility: "Applicants must ship a working demo. ".repeat(8) } })) as Event[];
      const r = rank(user as never, events, now, { reasonsFor: "push" });
      expect(r.push).toBeDefined();
      expect(n).toBeLessThanOrEqual(1);
    } finally { proto.segment = orig; }
  });
});
