import { STARTER_TOKENS } from "./config";
import type { Event } from "./types";

// Pure ranker (handoff section 6). No I/O and no clock: `now` is a parameter.

export type UserProfile = {
  followedTokens: string[];            // token symbols, e.g. "JUP"
  followedPools: string[];             // pool ids as the liquidity collector writes them in subject.pool
  holdings: Record<string, number>;    // token symbol -> USD value held
  skills: string[];
  region?: string;
  declaredPackages: Record<string, number>; // npm package -> major version the repo declares
  pushedEventIds: string[];            // events already pushed to this user
};

export type RankResult = {
  push?: Event;                        // at most one, top pushable event, only if it clears the bar
  feed: Event[];                       // every qualifying event, best first (includes the push)
  reasons: Record<string, string[]>;   // event id -> plain sentences on why it is shown
  runnerUp?: string;                   // one line on why the next event waited
};

// Thresholds (starting values, tune).
export const PRICE_MOVE_MIN_PCT = 8;          // |24h move| in percent
export const WITHDRAWAL_MIN_USD = 25_000;     // collectors give no pool TVL, so only the USD floor applies
// Score parts.
export const FOLLOW_POINTS = 40;
export const EXPOSURE_MAX_POINTS = 15;        // cap: a big holding cannot add more than this
export const EXPOSURE_FULL_USD = 1_000;       // holding at which the cap is reached
export const SIZE_MIN_POINTS = 12.5;          // size at the threshold (8% move, $25,000 withdrawal)
export const SIZE_MAX_POINTS = 30;            // size at twice the move (16%) or four times the floor ($100,000)
export const FRESH_MAX_POINTS = 10;
export const FRESH_WINDOW_HOURS = 24;
export const DEADLINE_MAX_POINTS = 20;
export const DEADLINE_WINDOW_HOURS = 168;     // deadline closer than a week starts to score
export const DEADLINE_FULL_HOURS = 24;        // closing within a day scores full deadline points
export const NO_DEADLINE_POINTS = 14;         // no deadline: fit and freshness decide (handoff 4c). A match
                                              // on two skills clears the opportunity bar for about 9 hours
                                              // after it is published; one skill never does.
// Cross-type urgency (Joshua, 2026-12-11): a skill match is explicit interest, like a follow, so it earns
// base points, and opportunities clear a bar raised by the same amount (their push rules are unchanged).
// With these values an opportunity closing within a day on two skills (63+) or an SDK major published
// a few hours ago (63+) beats a fresh followed 8% move with no holding (62.5); a fresh 16% move (80)
// beats every opportunity (at most 78) and SDK major (at most 65).
export const OPP_MATCH_POINTS = 28;
export const MAX_PUSH_AGE_HOURS = 48;         // market events older than this stay in the feed but never push
export const SDK_MAX_PUSH_AGE_HOURS = 168;    // a major release older than a week no longer pushes
                                              // (opportunities have no age cap: their deadline decides)
export const CLOCK_SKEW_MS = 5 * 60_000;      // an event stamped later than now + this is not known yet
const MAX_PCT = 10_000, MAX_USD = 1e12;       // beyond these a value is corrupt, not news
export const FIT_BASE_POINTS = 10;            // first matching skill
export const FIT_EXTRA_POINTS = 5;            // each further matching skill
export const FIT_MAX_POINTS = 20;
export const SDK_POINTS = 55;
export const PUSH_BAR = 35;
export const OPP_PUSH_BAR = PUSH_BAR + OPP_MATCH_POINTS;

const HOUR = 3_600_000;
const norm = (s: string) => s.trim().toLowerCase();
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const usd = (n: number) => "$" + Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, ",");
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
const hours = (n: number) => (n < 1 ? "under an hour" : n < 48 ? plural(Math.round(n), "hour") : plural(Math.round(n / 24), "day"));
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
// A major version as people write it: a whole number that prints without exponent notation.
const major = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v < 1000;
// Collector text can end mid-emoji (titles are cut at 200 UTF-16 units), so every sentence the ranker
// returns replaces each unpaired surrogate with an ellipsis: no reason or runner-up line carries a broken
// character, and a quote marks where a character was left out instead of losing it silently (Codex r4).
const whole = (t: string) => t.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\u2026");
// At most `max` characters as people see them (grapheme clusters), so a flag, a skin-toned or a joined
// emoji is never split; an ellipsis marks a cut.
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
// The segment iterator is lazy: it stops one past `max`, so a 1,000-character quote costs about as much
// as a 120-character one (adversary br1).
const cut = (t: string, max: number) => {
  const cs: string[] = [];
  for (const g of graphemes.segment(t)) if (cs.push(g.segment) > max) return cs.slice(0, max - 1).join("") + "\u2026";
  return t;
};

// `why` is built only when asked for: the push sender ranks every phone and needs one event's reasons,
// and quoting listing text for every event costs CPU per phone (adversary ps16).
// k is the score as an exact integer (see key()); score = k / (GRID * UNIT) is only for reading.
type Scored = { e: Event; k: number; score: number; bar: number; pushable: boolean; web?: boolean; why: () => string[]; label: string; held: boolean };
type Blocked = "held" | "web" | "pushed" | "old" | undefined;

// Scores are compared as exact integers, so two events whose scores are equal tie exactly (and the id
// decides), and between change points a score moves in a straight line with no rounding noise (adversary
// rk58: two equal scores computed in floating point flipped between each other second by second). The
// only parts that change with time, freshness and deadline points, are counted in whole units: points
// times UNIT, from whole milliseconds. The fixed part is rounded to 1/GRID of a point (it does not change
// with time, so this adds no noise over time; two fixed parts closer than 1/GRID may tie and the id then
// decides). key() = fixed * GRID * UNIT + units * GRID stays below Number.MAX_SAFE_INTEGER for any score
// up to the sum of every points constant, checked here.
const UNIT = (DEADLINE_WINDOW_HOURS - DEADLINE_FULL_HOURS) * HOUR;
const GRID = 65_536;
if (UNIT % (FRESH_WINDOW_HOURS * HOUR) !== 0 || !Number.isInteger(FRESH_MAX_POINTS) || !Number.isInteger(DEADLINE_MAX_POINTS)) throw new Error("ranker: score units are not exact");
if ((FOLLOW_POINTS + EXPOSURE_MAX_POINTS + SIZE_MAX_POINTS + FRESH_MAX_POINTS + DEADLINE_MAX_POINTS + OPP_MATCH_POINTS + FIT_MAX_POINTS + NO_DEADLINE_POINTS + SDK_POINTS) * GRID * UNIT >= Number.MAX_SAFE_INTEGER) throw new Error("ranker: score keys could exceed the exact integer range");
const key = (fixed: number, units: number) => Math.round(fixed * GRID) * UNIT + units * GRID;
const read = (k: number) => k / (GRID * UNIT);
// Freshness in units: FRESH_MAX_POINTS at age 0, falling to 0 at FRESH_WINDOW_HOURS.
function freshUnits(e: Event, now: Date): number {
  const W = FRESH_WINDOW_HOURS * HOUR;
  const age = now.getTime() - Date.parse(e.observedAt);
  const left = Number.isFinite(age) ? Math.min(W, Math.max(0, W - Math.max(0, age))) : 0;
  return FRESH_MAX_POINTS * left * (UNIT / W);
}
// Deadline points in units: 0 a week or more before the deadline, rising to DEADLINE_MAX_POINTS a day before.
function deadlineUnits(leftMs: number): number {
  return DEADLINE_MAX_POINTS * Math.min(UNIT, Math.max(0, DEADLINE_WINDOW_HOURS * HOUR - Math.max(leftMs, DEADLINE_FULL_HOURS * HOUR)));
}
function scored(fixed: number, units: number, rest: Omit<Scored, "k" | "score">): Scored {
  const k = key(fixed, units);
  return { ...rest, k, score: read(k) };
}
const meetsBar = (s: Scored) => s.k >= key(s.bar, 0);

// The times at which anything time-dependent in this event's score or eligibility changes: it becomes
// known, freshness starts and stops falling, deadline points start and stop rising, an age limit or the
// deadline passes. Between two consecutive points every score is linear in time and every eligibility is
// constant (adversary ps20); pushHolds cuts an interval at them.
export function changePoints(e: Event): number[] {
  const at = Date.parse(e.observedAt);
  if (!Number.isFinite(at)) return [];
  const pts = [at - CLOCK_SKEW_MS, at, at + FRESH_WINDOW_HOURS * HOUR, at + MAX_PUSH_AGE_HOURS * HOUR, at + SDK_MAX_PUSH_AGE_HOURS * HOUR];
  const dl = e.type === "opportunity" && e.deadline ? Date.parse(e.deadline) : NaN;
  if (Number.isFinite(dl)) pts.push(dl - DEADLINE_WINDOW_HOURS * HOUR, dl - DEADLINE_FULL_HOURS * HOUR, dl);
  return pts;
}

// An event with a readable time no later than `now` (plus clock skew). Anything else is not known yet.
function known(e: Event, now: Date): boolean {
  const at = Date.parse(e.observedAt);
  return Number.isFinite(at) && at <= now.getTime() + CLOCK_SKEW_MS;
}

// The profile folded once per rank() call, not once per event: the push sender ranks up to 25 phones over
// hundreds of events, and folding every skill for every listing cost CPU per phone (adversary ps17).
type Folded = { follow: Set<string>; held: Map<string, number>; have: Set<string>; region?: string };
function fold(user: UserProfile): Folded {
  const held = new Map<string, number>();
  // The same token under two spellings ("JUP", "jup"): the largest holding counts, in any key order.
  for (const [t, v] of Object.entries(user.holdings)) held.set(norm(t), Math.max(held.get(norm(t)) ?? 0, num(v) ? v : 0));
  return { follow: new Set(user.followedTokens.map(norm)), held, have: new Set(user.skills.map(norm)), ...(user.region ? { region: norm(user.region) } : {}) };
}

function score(user: UserProfile, f: Folded, e: Event, now: Date): Scored | undefined {
  // An event with no readable time, or from after `now` (a replay clock behind live data, or a bad
  // stamp), is not ranked.
  if (!known(e, now)) return undefined;
  const fresh = freshUnits(e, now);
  if (e.type === "price_move" || e.type === "liquidity_withdrawal") {
    const tok = e.subject.token ?? "";
    const tokenFollowed = !!tok && f.follow.has(norm(tok));
    const poolFollowed = e.type === "liquidity_withdrawal" && !!e.subject.pool && user.followedPools.includes(e.subject.pool);
    const followed = tokenFollowed || poolFollowed;
    const heldUsd = f.held.get(norm(tok)) ?? 0;
    const held = heldUsd > 0;
    if (!followed && !held) return undefined;
    let size: number, label: string;
    const why: string[] = [];
    const who = tok || "this pool";
    if (e.type === "price_move") {
      const pct = e.evidence.pctMove;
      if (!num(pct) || Math.abs(pct) < PRICE_MOVE_MIN_PCT || pct < -100 || pct > MAX_PCT) return undefined;
      size = SIZE_MIN_POINTS + (SIZE_MAX_POINTS - SIZE_MIN_POINTS) * clamp01((Math.abs(pct) - PRICE_MOVE_MIN_PCT) / PRICE_MOVE_MIN_PCT);
      const shown = (Math.round(Math.abs(pct) * 10) / 10).toString();
      why.push(`${who} ${pct < 0 ? "fell" : "rose"} ${shown}% in 24 hours.`);
      label = `${who}'s ${shown}% ${pct < 0 ? "fall" : "rise"}`;
    } else {
      const amt = e.evidence.amountUsd;
      if (!num(amt) || amt < WITHDRAWAL_MIN_USD || amt > MAX_USD) return undefined;
      size = SIZE_MIN_POINTS + (SIZE_MAX_POINTS - SIZE_MIN_POINTS) * clamp01((amt - WITHDRAWAL_MIN_USD) / (3 * WITHDRAWAL_MIN_USD));
      // The tracked pool by its own name (e.g. SHACK / JUP), never "the JUP pool", which reads as JUP's
      // own pool (adversary rk49 suspicion).
      const name = STARTER_TOKENS.find((t) => t.pool === e.subject.pool)?.poolName;
      const pool = name ? `the ${name} pool` : tok ? `a ${tok} pool` : "this pool";
      why.push(`${usd(amt)} was withdrawn from ${pool} in one transaction.`);
      label = `The ${usd(amt)} withdrawal from ${pool}`;
    }
    if (tokenFollowed) why.unshift(`You follow ${tok}.`);
    else if (poolFollowed) why.unshift("You follow this pool.");
    if (held) why.push(`You hold ${tok}, which counts a little but never wins on its own.`);
    const exposure = EXPOSURE_MAX_POINTS * clamp01(heldUsd / EXPOSURE_FULL_USD);
    return scored((followed ? FOLLOW_POINTS : 0) + exposure + size, fresh, { e, bar: PUSH_BAR, pushable: followed, why: () => why, label, held });
  }
  if (e.type === "opportunity") {
    const dl = e.deadline ? Date.parse(e.deadline) : undefined;
    if (dl !== undefined && (!Number.isFinite(dl) || dl <= now.getTime())) return undefined;
    const title = e.evidence.title ? `"${e.evidence.title}"` : "The opportunity";
    const left = dl === undefined ? undefined : (dl - now.getTime()) / HOUR;
    const closes = left === undefined ? [] : [`It closes in ${hours(left)}.`];
    // Found on the open web (Joshua, 2026-12-11): shown in the feed, labelled, never pushed, and not
    // matched to skills, whatever skills it carries (adversary rk11: a web find with skills was pushed).
    if (e.evidence.source === "web") {
      const dlUnits = dl === undefined ? 0 : deadlineUnits(dl - now.getTime());
      return scored(0, dlUnits + fresh, { e, bar: OPP_PUSH_BAR, pushable: false, web: true, held: false, label: title,
        why: () => ["Found on the web; not matched to your skills.", ...closes] });
    }
    const matched = [...new Map((e.requirements?.skills ?? []).filter((s) => f.have.has(norm(s))).map((s) => [norm(s), s])).values()];
    if (!matched.length) return undefined;
    const regions = (e.requirements?.region ?? []).map(norm);
    const unstated = !regions.length;
    const openToAll = regions.includes("global");
    const regionOk = unstated || openToAll || (f.region !== undefined && regions.includes(f.region));
    // On Superteam "Global" is the term for a listing open everywhere, remote work included (Joshua,
    // 2026-12-13), so there is no separate remote rule: a listing matches in its regions or when Global.
    if (!regionOk) return undefined;
    const fit = Math.min(FIT_MAX_POINTS, FIT_BASE_POINTS + FIT_EXTRA_POINTS * (matched.length - 1));
    // Closing within a day is as urgent as it gets (full points); from a day to a week, points fall away.
    const noDeadline = dl === undefined ? NO_DEADLINE_POINTS : 0;
    const dlUnits = dl === undefined ? 0 : deadlineUnits(dl - now.getTime());
    // No structured region is not proof that anyone may apply: say so, and quote who can apply if the
    // listing states it (free text the ranker does not evaluate).
    // Quoted as the listing wrote it, line breaks and spacing included; only outer whitespace is trimmed.
    const why = () => {
      const elig = (e.requirements?.eligibility ?? "").trim();
      // A region says where, not who: the listing's own eligibility text is quoted whenever it has some.
      const asks = elig ? `; the listing asks: "${cut(elig, 120)}"` : "";
      const where = openToAll ? `Its region is listed as Global${asks}.`
        : unstated ? `Its region is not stated${asks}.`
        : `It is listed for your region${asks}.`;
      return [`This opportunity matches your skills: ${matched.join(", ")}.`, where, ...closes];
    };
    return scored(OPP_MATCH_POINTS + fit + noDeadline, fresh + dlUnits, { e, bar: OPP_PUSH_BAR, pushable: true, why, label: title, held: false });
  }
  // sdk_major
  const pkg = e.subject.pkg ?? "";
  const declared = Object.hasOwn(user.declaredPackages, pkg) ? user.declaredPackages[pkg] : undefined;
  if (!major(declared) || !major(e.evidence.major) || e.evidence.major <= declared) return undefined;
  return scored(SDK_POINTS, fresh, {
    e, bar: PUSH_BAR, pushable: true, held: false, label: `The ${pkg} release`,
    why: () => [`Your repo declares ${pkg} ${declared}.x.`, `A newer major, ${e.evidence.major}.x, is available.`],
  });
}

// Feed tiers: events that may push, then events personal to the user that may not (held only), then
// web finds, which are not matched to the user at all (Joshua, 2026-12-11).
const tier = (s: Scored) => (s.pushable ? 0 : s.web ? 2 : 1);

// `reasonsFor: "push"` (the push sender) explains only the push: `reasons` then holds at most the push's id
// and `runnerUp` is left out. `reasonsFor: { first: n }` (GET /brief, which shows only the first n) explains
// only the first n of the feed, with `runnerUp` as usual: reasons cost CPU (grapheme cuts of listing text),
// so 600 loaded events must not pay for 570 never shown (adversary br1). The feed, the order and the push
// are the same in every mode.
// Why an event could not be the push at `now`, whatever its score.
function blockedAt(s: Scored, pushed: Set<string>, now: Date): Blocked {
  const age = (now.getTime() - Date.parse(s.e.observedAt)) / HOUR;
  const recent = s.e.type === "opportunity" || age <= (s.e.type === "sdk_major" ? SDK_MAX_PUSH_AGE_HOURS : MAX_PUSH_AGE_HOURS);
  return s.web ? "web" : !s.pushable ? "held" : pushed.has(s.e.id) ? "pushed" : !recent ? "old" : undefined;
}

// The one price observation a price_move stands for: copies with the same token, reading time and move
// are one observation, whatever ids they were stored under (an earlier build keyed the id by the fetch
// window, adversary rk42c). Undefined for any other event.
function readingOf(e: Event): string | undefined {
  const v = e.evidence.pctMove;
  if (e.type !== "price_move" || typeof e.subject.token !== "string" || typeof v !== "number") return undefined;
  return JSON.stringify([e.subject.token.trim().toLowerCase(), Date.parse(e.observedAt), v]);
}

// The events rank() ranks at `now`. One entry per event id, so a duplicate never lists twice or runs up
// against itself: callers pass unique ids (D1 keys events by id); if two differ anyway, the later
// observedAt wins, then the larger JSON, so the result never depends on input order. Copies with an
// unreadable or future time are dropped first, so they never displace a copy that was known at `now`
// (Codex ranker r3). Then one price event per reading (readingOf): the copy already pushed is kept, else
// the smallest id, so the result never depends on order.
function present(events: Event[], pushedIds: Set<string>, now: Date): Event[] {
  const byId = new Map<string, Event>();
  for (const e of events) {
    if (!known(e, now)) continue;
    const had = byId.get(e.id);
    if (!had) { byId.set(e.id, e); continue; }
    const d = Date.parse(e.observedAt) - Date.parse(had.observedAt);
    if (d > 0 || (!(d < 0) && JSON.stringify(e) > JSON.stringify(had))) byId.set(e.id, e);
  }
  const byReading = new Map<string, Event>();
  const unique: Event[] = [];
  for (const e of byId.values()) {
    const k = readingOf(e);
    if (k === undefined) { unique.push(e); continue; }
    const had = byReading.get(k);
    const better = !had || (pushedIds.has(e.id) !== pushedIds.has(had.id) ? pushedIds.has(e.id) : e.id < had.id);
    if (better) byReading.set(k, e);
  }
  for (const e of byReading.values()) unique.push(e); // a loop, not a spread: no argument-count limit (adversary rk46c)
  return unique;
}

// Whether rank()'s push is the event `id` at every whole millisecond from `from` to `to`, both included
// (the push sender: between two clock readings around its claim, Codex push r8 F1). Exact, and it ranks
// nothing: the push at t is the qualifying event (not blocked, score at or over its bar) with the highest
// key, the lower id on a tie, among the events present() keeps. So `id` is the push throughout iff it
// qualifies throughout and no other id ever both qualifies and beats it. Whether an id is kept at t
// depends only on its own copies and on the ids sharing a price reading with one of them (its group).
// For each other id, the interval is cut at every change point (ranker changePoints) of the two groups:
// each cut is checked on its own, and strictly between two cuts which copies are kept, every eligibility
// and the blocked rule are constant and both keys are linear (exact integers); a step or a bend happens
// only at a cut. There "qualifies" and "beats" are each one linear inequality, so each holds on one
// contiguous run of milliseconds, found from the ends and by bisection, and the two runs must not meet.
// Cost per phone: a few scorings per candidate, plus a bisection only where a candidate crosses its bar
// or the chosen event's key inside a piece. It replaces ranking at check times under a run-wide cap,
// which could leave one phone unsent run after run (Codex push r9 F1).
export function pushHolds(user: UserProfile, events: Event[], id: string, from: number, to: number, pointsOf: (e: Event) => number[] = changePoints): boolean {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from > to) throw new RangeError("pushHolds: times must be whole milliseconds, from <= to");
  const folded = fold(user);
  const pushed = new Set(user.pushedEventIds);
  const copies = new Map<string, Event[]>();
  const byReading = new Map<string, Set<string>>();
  for (const e of events) {
    const c = copies.get(e.id);
    if (c) c.push(e); else copies.set(e.id, [e]);
    const k = readingOf(e);
    if (k !== undefined) { const r = byReading.get(k); if (r) r.add(e.id); else byReading.set(k, new Set([e.id])); }
  }
  if (!copies.has(id)) return false;
  // An id's group: its copies and the copies of every id sharing a price reading with one of them.
  const group = (of: string): Event[] => {
    const ids = new Set([of]);
    for (const e of copies.get(of)!) { const k = readingOf(e); if (k !== undefined) for (const o of byReading.get(k)!) ids.add(o); }
    return [...ids].flatMap((o) => copies.get(o)!);
  };
  // An id's key and bar key at t, when present() keeps it from these events and it is scored and not
  // blocked; undefined otherwise.
  type State = { k: number; bar: number } | undefined;
  const stateOf = (of: string, evs: Event[], t: number): State => {
    const now = new Date(t);
    const e = present(evs, pushed, now).find((x) => x.id === of);
    const s = e && score(user, folded, e, now);
    return s && !blockedAt(s, pushed, now) ? { k: s.k, bar: key(s.bar, 0) } : undefined;
  };
  const mine = group(id);
  const xs = new Map<number, State>();
  const x = (t: number) => { if (!xs.has(t)) xs.set(t, stateOf(id, mine, t)); return xs.get(t); };
  const qual = (s: State) => !!s && s.k >= s.bar;
  // Times strictly inside the interval where anything about these events can step or bend.
  const cuts = (evs: Event[], into: Set<number>) => {
    if (to - from > 1) for (const e of evs) for (const c of pointsOf(e)) if (c > from && c < to) into.add(c);
  };
  const mineCuts = new Set<number>([from, to]);
  cuts(mine, mineCuts);
  // The run of [p, q] where a predicate that is one linear inequality on [p, q] holds, or undefined.
  const run = (holds: (t: number) => boolean, p: number, q: number): [number, number] | undefined => {
    const a = holds(p), b = holds(q);
    if (a && b) return [p, q];
    if (!a && !b) return undefined;
    let lo = p, hi = q; // holds(lo) === a, holds(hi) === b
    while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (holds(mid) === a) lo = mid; else hi = mid; }
    return a ? [p, lo] : [hi, q];
  };
  // 1. The chosen event qualifies throughout.
  const mb = [...mineCuts].sort((m, n) => m - n);
  for (const t of mb) if (!qual(x(t))) return false;
  for (let i = 0; i + 1 < mb.length; i++) {
    const p = mb[i]! + 1, q = mb[i + 1]! - 1;
    if (p <= q && (!qual(x(p)) || !qual(x(q)))) return false; // one eligibility and linear on [p, q]
  }
  // 2. No other id qualifies and beats it at any millisecond.
  for (const other of copies.keys()) {
    if (other === id) continue;
    const theirs = mine.concat(group(other).filter((e) => !mine.includes(e)));
    const y = (t: number) => stateOf(other, theirs, t);
    const tie = other < id ? 0 : 1; // beats: a higher key, or an equal key and the lower id
    const bounds = new Set(mineCuts);
    cuts(theirs, bounds);
    const b = [...bounds].sort((m, n) => m - n);
    for (const t of b) { const s = y(t); if (qual(s) && s!.k - x(t)!.k >= tie) return false; }
    for (let i = 0; i + 1 < b.length; i++) {
      const p = b[i]! + 1, q = b[i + 1]! - 1;
      if (p > q || !y(p)) continue; // not kept, scored or unblocked anywhere in [p, q]
      const over = run((t) => qual(y(t)), p, q);
      if (over && run((t) => y(t)!.k - x(t)!.k >= tie, over[0], over[1])) return false;
    }
  }
  return true;
}

export function rank(user: UserProfile, events: Event[], now: Date, opts: { reasonsFor?: "all" | "push" | { first: number } } = {}): RankResult {
  const unique = present(events, new Set(user.pushedEventIds), now);
  // Events the user only holds come after the ones they follow: holding helps but never wins alone,
  // not even the top of the feed.
  const folded = fold(user);
  const scored = unique.map((e) => score(user, folded, e, now)).filter((s): s is Scored => !!s)
    .sort((a, b) => tier(a) - tier(b) || b.k - a.k || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0)); // code units: no two ids tie
  const pushed = new Set(user.pushedEventIds);
  const ageHours = (s: Scored) => (now.getTime() - Date.parse(s.e.observedAt)) / HOUR;
  const blocked = (s: Scored) => blockedAt(s, pushed, now);
  const top = scored.find((s) => !blocked(s) && meetsBar(s));
  if (top) scored.splice(scored.indexOf(top), 1), scored.unshift(top); // the push is the top card
  const reasons: Record<string, string[]> = Object.create(null); // any id is a plain key, "__proto__" too
  const pushOnly = opts.reasonsFor === "push";
  const explained = pushOnly ? (top ? [top] : []) : typeof opts.reasonsFor === "object" ? scored.slice(0, Math.max(0, opts.reasonsFor.first)) : scored;
  for (const s of explained) reasons[s.e.id] = s.why().map(whole);
  // The runner-up line explains the push: with no push there is nothing to explain against.
  const next = !pushOnly && top && scored.find((s) => s !== top);
  let runnerUp: string | undefined;
  if (top && next) {
    const b = blocked(next);
    const name = next.label === top.label ? "Another event like it" : next.label;
    // Held-only: not "also qualified", which it may not have (adversary rk17 suspicion).
    runnerUp = b === "held" ? `${name} is something you only hold and do not follow, so it was not sent as an alert and stayed in your feed.`
      : b === "pushed" ? `${name} already reached you earlier, so it stayed in your feed.`
      : b === "web" ? `${name} was found on the web and is not matched to your skills, so it stayed in your feed.`
      : b === "old" ? `${name} is from ${hours(ageHours(next))} ago, too old to send as an alert, so it stayed in your feed.`
      : !meetsBar(next) ? `${name} is not urgent or close enough to your interests for an alert, so it stayed in your feed.`
      : next.k === top.k ? `${name} mattered just as much, but only one alert is sent at a time, so it stayed in your feed.`
      : `${name} also qualified, but ${next.label === top.label ? "this one" : top.label.replace(/^The /, "the ")} mattered more to you, so it stayed in your feed.`;
  }
  return { ...(top ? { push: top.e } : {}), feed: scored.map((s) => s.e), reasons, ...(runnerUp ? { runnerUp: whole(runnerUp) } : {}) };
}
