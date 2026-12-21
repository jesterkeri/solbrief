import { it, expect, vi, beforeEach, afterEach } from "vitest";
// Adversary pass ticker2: delivery timing, catch-up bound, handler failure and retry (a351194).
const ran: string[] = [];
let failNext = 0; // unused knob kept for killed-invocation experiments
vi.mock("../src/runner", () => ({
  runCollector: async (_e: unknown, name: string) => {
    ran.push(name);
    if (failNext > 0) { failNext--; throw new Error("invocation killed"); }
  },
}));
const { Ticker, TICK_MS, MAX_CATCHUP_TICKS } = await import("../src/ticker");
const { groupAt } = await import("../src/schedule");

function makeTicker() {
  const kv = new Map<string, unknown>();
  let at: number | null = null;
  const storage = {
    getAlarm: async () => at,
    get: async (k: string) => kv.get(k),
    put: async (k: string, v: unknown) => { kv.set(k, v); },
    setAlarm: async (n: number) => { at = n; },
  };
  return { ticker: new Ticker({ storage } as never, {} as never), kv, getAt: () => at, setAt: (n: number | null) => { at = n; } };
}

const T0 = Date.UTC(2026, 11, 15, 12, 0, 0);
beforeEach(() => { ran.length = 0; failNext = 0; vi.useFakeTimers({ now: T0 }); });
afterEach(() => vi.useRealTimers());

// The real runtime clears the alarm while the handler runs, and fires again at once when the new alarm is in the past.
async function drain(h: ReturnType<typeof makeTicker>, now: number, max = 100) {
  const dues: number[] = [];
  vi.setSystemTime(now);
  while (h.getAt() !== null && h.getAt()! <= now && dues.length < max) {
    dues.push(h.kv.get("due") as number);
    h.setAt(null);
    await h.ticker.alarm();
  }
  return dues;
}

it("an alarm three hours late replays at most the last 12 ticks and none older than an hour", async () => {
  const h = makeTicker();
  h.kv.set("due", T0 - 36 * TICK_MS); h.setAt(T0 - 36 * TICK_MS);
  const now = T0 + 1000;
  const dues = await drain(h, now);
  const oldestAllowed = T0 - (MAX_CATCHUP_TICKS - 1) * TICK_MS;
  // Author's change (disclosed): `dues` records the stored key before each alarm, and the first one is the
  // stale 3-hour-old key that the alarm clamps rather than runs. So the bound is checked on what ran: the
  // groups of exactly the 12 ticks oldestAllowed .. T0, in order.
  expect(dues.length).toBeLessThanOrEqual(MAX_CATCHUP_TICKS);
  const expected = Array.from({ length: MAX_CATCHUP_TICKS }, (_, i) => groupAt(oldestAllowed + i * TICK_MS))
    // The push group runs the release alerts, then the event alerts (src/release.ts, 21 Dec 2026).
    .flatMap((g) => (g === "market" ? ["prices", "liquidity"] : g === "push" ? ["release", "push"] : g ? [g] : []));
  expect(ran).toEqual(expected);
});

it("a request after the alarm chain broke does not skip ticks inside the last hour", async () => {
  const h = makeTicker();
  // ticks up to T0 ran; next stored tick T0+5m was armed, then the alarm was lost (retries exhausted)
  h.kv.set("due", T0 + TICK_MS); h.setAt(null);
  vi.setSystemTime(T0 + 30 * 60_000 + 1000);
  await h.ticker.fetch(new Request("https://ticker/ensure"));
  const dues = await drain(h, T0 + 30 * 60_000 + 1000);
  // ticks T0+5m .. T0+30m are 6, all inside the last hour, each must run once
  expect(dues).toEqual([5, 10, 15, 20, 25, 30].map((m) => T0 + m * 60_000));
});
