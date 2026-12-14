import { describe, expect, it } from "vitest";
import { changePoints, pushHolds, rank } from "../src/ranker";
import type { Event } from "../src/types";

// pushHolds(user, events, id, from, to): whether rank()'s push is `id` at every whole millisecond from
// `from` to `to`. Ported from the pushCheckTimes tests (Codex push r9 F1, disclosed): the generators and
// cases are unchanged; where the premise was "the same push at both ends and at every returned time" it is
// now "pushHolds is true". Property: whenever pushHolds is true, the push is that event at random instants
// and at every change point of every event. Events are placed so their change points fall inside a 2 h window.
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

describe("ranker pushHolds", () => {
  it("when pushHolds is true the push is that event throughout (400 random sets)", () => {
    let held = 0, changed = 0;
    for (let round = 0; round < 400; round++) {
      const events = Array.from({ length: 4 + rnd(12) }, (_, i) => make(i));
      const u = { ...user, pushedEventIds: rnd(4) ? [] : [events[0]!.id] };
      const push = (t: number) => rank(u as never, events, new Date(t), { reasonsFor: "push" }).push?.id;
      const first = push(T);
      const all = new Set<number>();
      for (const e of events) for (const c of changePoints(e)) for (const t of [c - 1, c, c + 1]) if (t > T && t < T + W) all.add(t);
      if (first === undefined || !pushHolds(u as never, events, first, T, T + W)) { changed++; continue; }
      held++;
      for (const t of all) expect(push(t), `round ${round} at change point ${t - T} ms`).toBe(first);
      for (let i = 0; i < 100; i++) { const t = T + rnd(W); expect(push(t), `round ${round} at ${t - T} ms`).toBe(first); }
    }
    // Not vacuous: many sets keep a push across the window, and many do not.
    expect(held).toBeGreaterThan(100);
    expect(changed).toBeGreaterThan(20);
  }, 120_000);
});

// Adversary rk56 (archived, not kept as written): its test asserted that every event that is the push
// somewhere in an interval is the push at an end or at a returned time, which the earlier comment and
// stated rule claimed ("every time at which rank()'s push can change") and the function never did. The
// claim was wrong, not the sender. Its case, kept here: the push runs A, then C, then B across one hour
// with no change point inside, so neither A (the push at the start) nor C holds across the hour.
describe("two scores crossing with no change point between (adversary rk56's case)", () => {
  it("A, C, B across an hour: pushHolds is false for each, and true for A up to its last millisecond", () => {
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
    expect(push(T)).not.toBe(push(T + H));
    for (const id of ["A", "B", "C"]) expect(pushHolds(u as never, events, id, T, T + H)).toBe(false);
    // Exact at the edge: the first millisecond A is not the push, found by scanning.
    let m = T; while (push(m + 60_000) === "A") m += 60_000;
    let c = m; while (push(c) === "A") c++;
    expect(pushHolds(u as never, events, "A", T, c - 1)).toBe(true);
    expect(pushHolds(u as never, events, "A", T, c)).toBe(false);
    expect(pushHolds(u as never, events, push(c)!, c, c + 1_000)).toBe(push(c + 1_000) === push(c));
  });
});

// Added with the rk57c fix: the same property where a listing's score crosses its bar inside the window
// (rk57c's case had no change point there). Each set has a fresh, small followed price move and one or two
// 2- or 3-skill listings 9 to 13 h old, closing in 40 to 80 h, whose scores pass the opportunity bar (63)
// and the move's within 3 h, plus up to two random events; the push is sampled every minute. Before the
// fix this generator found 6 counterexamples in 1500 sets.
describe("ranker pushHolds with bar crossings inside the window (adversary rk57c)", () => {
  it("when pushHolds is true the push is that event at every minute (1500 random sets)", () => {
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
      if (first === undefined || !pushHolds(u as never, events, first, T, T + W3)) { changed++; continue; }
      held++;
      for (let t = T; t <= T + W3; t += 60_000) expect(push(t), `round ${round} at minute ${(t - T) / 60_000}`).toBe(first);
    }
    expect(held).toBeGreaterThan(1000);
    expect(changed).toBeGreaterThan(30);
  }, 120_000);
});

// Added with Codex push r9 F1: pushHolds is exact. Over short windows placed so that change points (an
// event becoming known, freshness ending, an age limit, a deadline and its ramp) fall inside, the push is
// computed by rank() at every millisecond, and pushHolds must be true exactly when it is one event
// throughout, for that event, and false for every other id.
describe("pushHolds is exact at every millisecond", () => {
  it("true iff rank()'s push is that event at every millisecond (300 random short windows)", () => {
    seed = 77;
    let held = 0, broke = 0;
    for (let round = 0; round < 300; round++) {
      const from = T + rnd(H), to = from + 1 + rnd(1_500);
      const spot = () => from - 200 + rnd(to - from + 400);
      const evs: Event[] = [];
      const n = 2 + rnd(6);
      for (let i = 0; i < n; i++) {
        const k = rnd(4);
        const back = [0, 5 * 60_000 * -1, 24 * H, 48 * H, 168 * H][rnd(5)]!;
        const at = new Date(spot() - back).toISOString();
        if (k === 0) evs.push({ id: `p${i}`, type: "price_move", observedAt: at, subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8 + rnd(12) } });
        else if (k === 1) evs.push({ id: `s${i}`, type: "sdk_major", observedAt: at, subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 9 } });
        else if (k === 2) evs.push({ id: `w${i}`, type: "liquidity_withdrawal", observedAt: at, subject: { token: "JUP" }, evidence: { source: "coingecko", amountUsd: 25_000 + rnd(80_000) } });
        else evs.push({ id: `o${i}`, type: "opportunity", observedAt: new Date(spot() - rnd(30) * H).toISOString(), subject: { listingSlug: `l${i}` },
          deadline: new Date(spot() + [0, 24, 168][rnd(3)]! * H).toISOString(), evidence: { source: "superteam", title: `L${i}` },
          requirements: { skills: [["Rust"], ["Rust", "Design"], ["Rust", "Design", "Go"]][rnd(3)]!, region: ["Global"] } } as Event);
      }
      // A second copy of one id now and then (rank() keeps the later once it is known), and the same price
      // reading under another id (one observation; the copy already pushed is kept, else the smaller id).
      if (rnd(5) === 0) evs.push({ ...evs[0]!, observedAt: new Date(spot()).toISOString() });
      const reading = evs.find((e) => e.type === "price_move");
      if (reading && rnd(3) === 0) evs.push({ ...reading, id: rnd(2) ? `a${reading.id}` : `z${reading.id}` });
      const pushedEventIds = rnd(4) ? [] : [evs[1]!.id];
      if (reading && rnd(4) === 0) pushedEventIds.push(evs[evs.length - 1]!.id);
      const u = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Rust", "Design", "Go"], declaredPackages: { "@solana/kit": 8 }, pushedEventIds };
      const pushes = new Set<string | undefined>();
      for (let t = from; t <= to; t++) pushes.add(rank(u as never, evs, new Date(t), { reasonsFor: "push" }).push?.id);
      const one = pushes.size === 1 ? [...pushes][0] : undefined;
      if (one !== undefined) held++; else broke++;
      for (const id of new Set(evs.map((e) => e.id))) expect(pushHolds(u as never, evs, id, from, to), `round ${round} id ${id}`).toBe(id === one);
    }
    // Not vacuous: both outcomes occur often.
    expect(held).toBeGreaterThan(30);
    expect(broke).toBeGreaterThan(30);
  }, 120_000);
});

// Added with Codex push r9 F1 (adversary rk61c suspicion: no test failed when a deadline-ramp point was
// dropped). The stated rule: changePoints lists every time an event's score bends or its eligibility steps.
describe("changePoints lists every bend and step", () => {
  it("an opportunity: known, freshness start and end, age limits, deadline ramp start and end, deadline", () => {
    const obs = T, dl = T + 200 * H;
    const e: Event = { id: "o", type: "opportunity", observedAt: new Date(obs).toISOString(), deadline: new Date(dl).toISOString(), subject: {}, evidence: { source: "superteam" }, requirements: { skills: ["Rust"] } } as Event;
    expect([...changePoints(e)].sort((a, b) => a - b)).toEqual([obs - 5 * 60_000, obs, obs + 24 * H, obs + 48 * H, obs + 168 * H, dl - 168 * H, dl - 24 * H, dl].sort((a, b) => a - b));
  });
  it("a market event: known, freshness start and end, age limits; nothing for a deadline", () => {
    const e: Event = { id: "p", type: "price_move", observedAt: new Date(T).toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 9 } };
    expect([...changePoints(e)].sort((a, b) => a - b)).toEqual([T - 5 * 60_000, T, T + 24 * H, T + 48 * H, T + 168 * H]);
    expect(changePoints({ ...e, observedAt: "not a time" })).toEqual([]);
  });
});
