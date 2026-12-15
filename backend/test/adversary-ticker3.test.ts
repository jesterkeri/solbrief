import { it, expect, vi, beforeEach, afterEach } from "vitest";
// Adversary pass ticker3 (601b3e2): randomized runtime model over Ticker alarm/fetch.
// Runtime model: one alarm handler at a time; the alarm is cleared on delivery; an alarm set at or before
// now fires again at once; storage writes issued in one synchronous turn commit together (or not at all when
// the process dies in that turn); a killed handler never resumes; fetch may interleave while a group runs.
const started: number[] = []; // tick (due) whose group started, in order
let currentDue = -1;
let onGroupStart: () => Promise<void> = async () => {};
vi.mock("../src/schedule", async (orig) => {
  const m = (await orig()) as typeof import("../src/schedule");
  return { ...m, groupAt: (t: number) => { currentDue = t; return m.groupAt(t); } };
});
vi.mock("../src/runner", () => ({
  runCollector: async (_e: unknown, name: string) => { if (name === "prices" || name === "superteam" || name === "npm" || name === "discovery" || name === "push") { started.push(currentDue); } await onGroupStart(); },
}));
const { Ticker, TICK_MS, MAX_TRIES, catchUpFrom } = await import("../src/ticker");
const { groupAt } = await import("../src/schedule");

beforeEach(() => { started.length = 0; });
afterEach(() => vi.useRealTimers());

class Dead extends Error {}

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }

function world(seed: number) {
  const r = rng(seed);
  const kv = new Map<string, unknown>();
  let alarm: number | null = null;
  let dead = false, killTurn = -1, turn = 0, turnOpen = false, killApplies = false;
  const beginTurn = () => { if (!turnOpen) { turnOpen = true; turn++; queueMicrotask(() => { turnOpen = false; }); } };
  const guard = () => {
    if (dead) throw new Dead();
    beginTurn();
    if (turn === killTurn) { dead = true; return !killApplies ? "drop" : "apply"; }
    return "apply";
  };
  const storage = {
    getAlarm: async () => { if (dead) throw new Dead(); const g = guard(); await Promise.resolve(); if (g === "drop" || dead) throw new Dead(); return alarm; },
    get: async (k: string) => { const g = guard(); await Promise.resolve(); if (g === "drop" || dead) throw new Dead(); return kv.get(k); },
    put: (k: string, v: unknown) => { if (dead) return Promise.reject(new Dead()); const g = guard(); if (g === "apply") kv.set(k, v); return (async () => { await Promise.resolve(); if (g === "drop") throw new Dead(); })(); },
    setAlarm: (n: number) => { if (dead) return Promise.reject(new Dead()); const g = guard(); if (g === "apply") alarm = n; return (async () => { await Promise.resolve(); if (g === "drop") throw new Dead(); })(); },
  };
  return {
    r, kv, storage,
    getAlarm: () => alarm, clearAlarm: () => { alarm = null; }, setAlarmRaw: (n: number | null) => { alarm = n; },
    arm: (killAtTurn: number, applies: boolean) => { dead = false; turn = 0; killTurn = killAtTurn; killApplies = applies; },
    isDead: () => dead,
    turnNow: () => turn,
  };
}

it("fuzz: no tick lost, no unexpected double run, one group per invocation", async () => {
  const problems: string[] = [];
  const stats = { inv: 0, started: 0, ticks: 0 };
  for (let seed = 1; seed <= 400 && problems.length < 3; seed++) {
    started.length = 0;
    const w = world(seed);
    const r = w.r;
    const start = Date.UTC(2026, 11, 15, 0, 0, 0);
    let now = start;
    vi.useFakeTimers({ now });
    let ticker = new Ticker({ storage: w.storage } as never, {} as never);
    // initial request arms
    vi.setSystemTime(now + 1000);
    await ticker.fetch(new Request("https://t/"));
    const killsAfterStart = new Map<number, number>();
    const horizon = start + 3 * 3600_000;
    let invocations = 0;
    let killedPending = false;
    const killedTicks = new Set<number>();
    const killsOf = new Map<number, number>();
    while (now < horizon && invocations < 2000) {
      const a = w.getAlarm();
      if (a === null) {
        // chain broken: a request arrives later
        now += 1 + Math.floor(r() * 10 * 60_000);
        vi.setSystemTime(now);
        w.arm(-1, false);
        await ticker.fetch(new Request("https://t/"));
        if (w.getAlarm() === null) { problems.push(`seed ${seed}: fetch did not arm`); break; }
        continue;
      }
      // deliver: possibly early (up to 3s), possibly late
      const early = r() < 0.2 ? Math.floor(r() * 3000) : 0;
      const late = r() < 0.3 ? Math.floor(r() * 20 * 60_000) : 0;
      now = Math.max(now, a - early + late);
      if (r() < 0.3 && late === 0) now = Math.max(now, a); // typically on time
      vi.setSystemTime(now);
      w.clearAlarm();
      if (r() < 0.3) ticker = new Ticker({ storage: w.storage } as never, {} as never);
      const kill = r() < 0.35;
      w.arm(kill ? 1 + Math.floor(r() * 7) : -1, r() < 0.5);
      const before = started.length;
      const startedBefore = started.slice();
      // fetch interleaves during group
      onGroupStart = async () => {
        if (r() < 0.5) { for (let i = 0; i < 3; i++) await Promise.resolve(); }
        if (r() < 0.5) { await new Ticker({ storage: w.storage } as never, {} as never).fetch(new Request("https://t/")); }
      };
      invocations++;
      // Author's change (disclosed): count kills per handled tick, since a tick killed MAX_TRIES times is
      // given up on by design (the bound the second test in this file asks for).
      const storedDue = w.kv.get("due") as number | undefined; // raw read: does not consume a kill turn
      const handled = typeof storedDue === "number" ? catchUpFrom(storedDue, now) : -1;
      let threw = false;
      try { await ticker.alarm(); } catch (e) { threw = true; }
      if (threw) killsOf.set(handled, (killsOf.get(handled) ?? 0) + 1);
      const ranNow = started.slice(before);
      const groups = new Set(ranNow);
      if (groups.size > 1) problems.push(`seed ${seed}: one invocation ran groups for ticks ${[...groups].join(",")}`);
      if (threw && ranNow.length) for (const t of groups) killedTicks.add(t);
      // a kill that left the group started or finished: tick counts as possibly-repeated
      void killsAfterStart; void startedBefore; void killedPending;
    }
    stats.inv += invocations; stats.started += started.length; stats.ticks += new Set(started).size;
    // invariants
    const counts = new Map<number, number>();
    for (const t of started) counts.set(t, (counts.get(t) ?? 0) + 1);
    const lastNow = now;
    for (let t = start + TICK_MS; t <= Math.min(lastNow, horizon) - TICK_MS * 14 && problems.length < 3; t += TICK_MS) {
      const g = groupAt(t);
      if (g === null) continue;
      const c = counts.get(t) ?? 0;
      if (c === 0 && (killsOf.get(t) ?? 0) < MAX_TRIES) problems.push(`seed ${seed}: tick ${new Date(t).toISOString()} (${g}) never ran`);
      if (c > 1 && !killedTicks.has(t)) problems.push(`seed ${seed}: tick ${new Date(t).toISOString()} (${g}) ran ${c} times with no kill after start`);
    }
    vi.useRealTimers();
  }
  console.log(JSON.stringify(stats));
  expect(problems).toEqual([]);
}, 60_000);

// A group whose invocation is killed every time (for example it always exceeds the Free-plan CPU limit and the
// runtime kills it). "due" stays on that tick until its group finishes, and the alarm was already set to
// tick + 5 min, which is in the past, so the runtime fires it again at once, over and over. Stated cost is one
// extra run per kill; nothing bounds the number of kills of the SAME tick, so the group (up to 50 outside
// requests each time) is hammered until the tick ages out of the one-hour catch-up window.
it("a tick whose invocation is killed every time is retried a bounded number of times, then given up on", async () => {
  const T = Date.UTC(2026, 11, 15, 0, 15); // :15, the market group
  // Tick T was started once and its invocation killed: "due" still names T, and the alarm for T + 5 min is due.
  vi.useFakeTimers({ now: T + TICK_MS });
  const kv = new Map<string, unknown>([["due", T]]);
  let alarm: number | null = T + TICK_MS;
  const storage = {
    getAlarm: async () => alarm,
    get: async (k: string) => kv.get(k),
    put: async (k: string, v: unknown) => { kv.set(k, v); },
    setAlarm: async (n: number) => { alarm = n; },
  };
  onGroupStart = async () => { throw new Dead(); }; // the invocation dies once the group has started
  started.length = 0;
  let invocations = 0;
  const MAX = 2000;
  // Real runtime: one handler at a time, alarm cleared on delivery, an alarm at or before now fires again at once.
  // Each killed invocation and restart takes 50 ms of wall clock.
  while (alarm !== null && alarm <= Date.now() && invocations < MAX) {
    alarm = null;
    invocations++;
    try { await new Ticker({ storage } as never, {} as never).alarm(); } catch { /* killed */ }
    vi.setSystemTime(Date.now() + 50);
  }
  onGroupStart = async () => {};
  const sameTick = started.filter((t) => t === T).length;
  // Two runs would be the stated cost of one kill. Allow a small retry budget; 2000 is "without bound".
  expect(sameTick).toBeLessThanOrEqual(5);
}, 60_000);
