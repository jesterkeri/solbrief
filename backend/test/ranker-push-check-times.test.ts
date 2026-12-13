import { describe, expect, it } from "vitest";
import { changePoints, pushCheckTimes, rank } from "../src/ranker";
import type { Event } from "../src/types";

// pushCheckTimes keeps only the change points of events that could be the push somewhere in the interval.
// Property: whenever rank()'s push is the same event at both ends and at every time it returns, it is the
// same event at every instant between, checked at random instants and at every change point of every
// event (the unfiltered set ps20 used). Events are placed so their change points fall inside a 2 h window.
let seed = 11;
const rnd = (n: number) => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (((t ^ (t >>> 14)) >>> 0) % n);
};
const H = 3_600_000;
const T = Date.parse("2026-12-13T12:00:00.000Z");
const W = 2 * H;
// A time whose distance before T is near one of the ranker's horizons, so its points land in [T, T + W].
const near = () => T + rnd(W + 20 * 60_000) - 10 * 60_000 - [0, 24, 48, 168][rnd(4)]! * H;
const make = (i: number): Event => {
  const k = rnd(4);
  const at = new Date(near()).toISOString();
  if (k === 0) return { id: `p${i}`, type: "price_move", observedAt: at, subject: { token: ["JUP", "BONK"][rnd(2)]! }, evidence: { source: "coingecko", pctMove: 8 + rnd(16) } };
  if (k === 1) return { id: `w${i}`, type: "liquidity_withdrawal", observedAt: at, subject: { token: "JUP" }, evidence: { source: "coingecko", amountUsd: 25_000 + rnd(100_000) } };
  if (k === 2) return { id: `s${i}`, type: "sdk_major", observedAt: at, subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 9 + rnd(3) } };
  const dl = T + rnd(W + 20 * 60_000) - 10 * 60_000 + [0, 24, 168][rnd(3)]! * H;
  return { id: `o${i}`, type: "opportunity", observedAt: new Date(near()).toISOString(), subject: { listingSlug: `l${i}` }, deadline: new Date(dl).toISOString(),
    evidence: { source: "superteam", title: `Listing ${i}` }, requirements: { skills: [["Rust"], ["Design", "Rust"], ["Design", "Rust", "Go"]][rnd(3)]!, region: ["Global"] } } as Event;
};
const user = { followedTokens: ["JUP"], followedPools: [], holdings: { BONK: 5_000 }, skills: ["Rust", "Design", "Go"], declaredPackages: { "@solana/kit": 8 }, pushedEventIds: [] as string[] };

describe("ranker pushCheckTimes", () => {
  it("the same push at both ends and at the returned times is the same push throughout (400 random sets)", () => {
    let held = 0, filtered = 0, changed = 0;
    for (let round = 0; round < 400; round++) {
      const events = Array.from({ length: 4 + rnd(12) }, (_, i) => make(i));
      const u = { ...user, pushedEventIds: rnd(4) ? [] : [events[0]!.id] };
      const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
      const first = push(T);
      const times = pushCheckTimes(u as never, events, T, T + W);
      const all = new Set<number>();
      for (const e of events) for (const c of changePoints(e)) for (const t of [c - 1, c, c + 1]) if (t > T && t < T + W) all.add(t);
      if (times.length < all.size) filtered++;
      if (push(T + W) !== first || times.some((t) => push(t) !== first)) { changed++; continue; }
      held++;
      for (const t of all) expect(push(t), `round ${round} at change point ${t - T} ms`).toBe(first);
      for (let i = 0; i < 100; i++) { const t = T + rnd(W); expect(push(t), `round ${round} at ${t - T} ms`).toBe(first); }
    }
    // Not vacuous: many sets keep a push across the window while the filter dropped points, and many change.
    expect(held).toBeGreaterThan(100);
    expect(filtered).toBeGreaterThan(100);
    expect(changed).toBeGreaterThan(20);
  }, 120_000);
});

// Adversary rk56 (archived, not kept as written): its test asserted that every event that is the push
// somewhere in an interval is the push at an end or at a returned time, which the earlier comment and
// stated rule claimed ("every time at which rank()'s push can change") and the function never did. The
// claim was wrong, not the sender: renamed pushCheckTimes, with the guarantee it does give. Its case, kept
// here: the push runs A, then C, then B across one hour with no change point inside, and the ends
// differ, so a caller sees the push change and sends nothing.
describe("pushCheckTimes is not every time the push changes (adversary rk56's case)", () => {
  it("A, C, B across an hour: the ends differ", () => {
    const at = (ms: number) => new Date(ms).toISOString();
    const op = (id: string, observedAt: number, deadline: number, skills: string[]): Event => ({
      id, type: "opportunity", observedAt: at(observedAt), deadline: at(deadline), subject: { listingSlug: id },
      evidence: { source: "superteam", title: id }, requirements: { skills, region: ["Global"] } });
    const A: Event = { id: "A", type: "price_move", observedAt: at(T - 12 * H), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 10.56 } };
    const events = [A, op("B", T - 30 * H, T + 60.72 * H, ["Rust", "Design", "Go"]), op("C", T - 30 * H, T + 10 * H, ["Rust", "Design"])];
    const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "Design", "Go"], declaredPackages: {}, pushedEventIds: [] as string[] };
    const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
    const seq: (string | undefined)[] = [];
    for (let t = T; t <= T + H; t += 60_000) if (seq[seq.length - 1] !== push(t)) seq.push(push(t));
    expect(seq).toEqual(["A", "C", "B"]);
    // Changed with the rk57c fix (disclosed): this asserted that nothing is returned, true until bar
    // crossings were added; B's crossing of its bar is now returned. What the case shows is unchanged:
    // the ends differ, so a caller sees the push change.
    expect(push(T)).not.toBe(push(T + H));
  });
});

// Added with the rk57c fix: the same property where a listing's score crosses its bar inside the window
// (rk57c's case had no change point there). Each set has a fresh, small followed price move and one or two
// 2- or 3-skill listings 9 to 13 h old, closing in 40 to 80 h, whose scores pass the opportunity bar (63)
// and the move's within 3 h, plus up to two random events; the push is sampled every minute. Before the
// fix this generator found 6 counterexamples in 1500 sets.
describe("ranker pushCheckTimes with bar crossings inside the window (adversary rk57c)", () => {
  it("the same push at both ends and at the returned times is the same push at every minute (1500 random sets)", () => {
    seed = 5;
    const W3 = 3 * H;
    const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "Design", "Go"], declaredPackages: {}, pushedEventIds: [] as string[] };
    let held = 0, changed = 0;
    for (let round = 0; round < 1500; round++) {
      const events: Event[] = [{ id: "x", type: "price_move", observedAt: new Date(T - rnd(30 * 60_000)).toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8 + rnd(12) / 10 } } as Event];
      const ny = 1 + rnd(2);
      for (let i = 0; i < ny; i++) events.push({ id: `y${i}`, type: "opportunity", observedAt: new Date(T - 9 * H - rnd(4 * H)).toISOString(), subject: { listingSlug: `y${i}` },
        deadline: new Date(T + (40 + rnd(40)) * H).toISOString(), evidence: { source: "superteam", title: "Y" }, requirements: { skills: rnd(2) ? ["Rust", "Design"] : ["Rust", "Design", "Go"], region: ["Global"] } } as Event);
      const n = rnd(3);
      for (let i = 0; i < n; i++) {
        if (rnd(2) === 0) events.push({ id: `m${i}`, type: "price_move", observedAt: new Date(T - rnd(20 * H)).toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8 + rnd(40) / 10 } } as Event);
        else events.push({ id: `o${i}`, type: "opportunity", observedAt: new Date(T - rnd(16 * H)).toISOString(), subject: { listingSlug: `l${i}` },
          ...(rnd(4) ? { deadline: new Date(T + (20 + rnd(60)) * H + rnd(H)).toISOString() } : {}), evidence: { source: "superteam", title: `L${i}` },
          requirements: { skills: [["Rust"], ["Rust", "Design"], ["Rust", "Design", "Go"]][rnd(3)]!, region: ["Global"] } } as Event);
      }
      const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
      const first = push(T);
      const times = pushCheckTimes(u as never, events, T, T + W3);
      if (push(T + W3) !== first || times.some((t) => push(t) !== first)) { changed++; continue; }
      held++;
      for (let t = T; t <= T + W3; t += 60_000) expect(push(t), `round ${round} at minute ${(t - T) / 60_000}`).toBe(first);
    }
    expect(held).toBeGreaterThan(1000);
    expect(changed).toBeGreaterThan(30);
  }, 120_000);
});
