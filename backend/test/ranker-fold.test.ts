import { expect, it } from "vitest";
import { rank } from "../src/ranker";
import type { Event } from "../src/types";

// The profile is folded once per rank() call (adversary ps17): adding skills, followed tokens or holdings to
// a profile costs a fixed amount per call, not that amount for every event ranked.
const now = new Date("2026-12-13T12:00:00Z");
const at = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const events: Event[] = [
  ...Array.from({ length: 300 }, (_, i) => ({ id: `o${i}`, type: "opportunity", observedAt: at(2), subject: { listingSlug: `l${i}` },
    evidence: { source: "superteam", title: `L${i}` }, requirements: { skills: ["skill0", "skill1", "skill2"], region: ["Germany"] } }) as Event),
  ...Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, type: "price_move", observedAt: at(1), subject: { token: `T${i % 3}` }, evidence: { source: "coingecko", pctMove: 12 } }) as Event),
];
const profile = (n: number) => ({
  skills: ["skill0", "skill1", "skill2", ...Array.from({ length: n - 3 }, (_, i) => `extra${i}`)],
  followedTokens: ["T0", "T1", "T2", ...Array.from({ length: n - 3 }, (_, i) => `X${i}`)],
  holdings: Object.fromEntries([["T0", 10], ["T1", 10], ["T2", 10], ...Array.from({ length: n - 3 }, (_, i) => [`H${i}`, 5])]),
  followedPools: [], declaredPackages: {}, region: "Germany", pushedEventIds: [],
});
const folds = (n: number) => {
  const orig = String.prototype.toLowerCase;
  let c = 0;
  String.prototype.toLowerCase = function (this: string) { c++; return orig.call(this); };
  try { rank(profile(n) as never, events, now, { reasonsFor: "push" }); } finally { String.prototype.toLowerCase = orig; }
  return c;
};
it("27 more skills, followed tokens and holdings cost about 81 more folds per call, not that per event", () => {
  const extra = folds(30) - folds(3);
  expect(extra).toBeLessThanOrEqual(200);
});
it("the same feed and push with the profile's entries in any spelling or order (control)", () => {
  const p = profile(30);
  const shuffled = { ...p, skills: [...p.skills].reverse().map((s) => ` ${s.toUpperCase()} `), followedTokens: [...p.followedTokens].reverse().map((t) => t.toLowerCase()),
    holdings: Object.fromEntries(Object.entries(p.holdings).reverse().map(([k, v]) => [k.toLowerCase(), v])) };
  const a = rank(p as never, events, now), b = rank(shuffled as never, events, now);
  expect(b.push?.id).toBe(a.push?.id);
  expect(b.feed.map((e) => e.id)).toEqual(a.feed.map((e) => e.id));
});
