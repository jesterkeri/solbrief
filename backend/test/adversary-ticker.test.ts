import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("../src/runner", () => ({ runCollector: async (_env: unknown, name: string) => void calls.push(name) }));

const { Ticker } = await import("../src/ticker");
const { default: worker } = await import("../src/index");

const T = Date.UTC(2026, 11, 15); // 00:00 UTC, a market tick
const MIN = 60_000;

// Storage stand-in. Like the real runtime it hands back the alarm time it was given, and a delivered alarm
// is consumed (getAlarm is null until the handler or a request sets a new one).
function fakeState() {
  let alarm: number | null = null;
  const kv = new Map<string, unknown>();
  const storage = {
    getAlarm: async () => alarm,
    // get/put added by the author (disclosed): the fix stores the armed tick beside the alarm.
    get: async (k: string) => kv.get(k),
    put: async (k: string, v: unknown) => void kv.set(k, v),
    setAlarm: async (t: number) => { alarm = t; },
  };
  return { state: { storage } as unknown as DurableObjectState, alarm: () => alarm, consume: () => { alarm = null; } };
}

beforeEach(() => { calls.length = 0; vi.useRealTimers(); });

describe("adversary ticker", () => {
  it("an alarm delivered 2m40s late still runs the group of its own tick, and no group runs twice", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    vi.useFakeTimers({ now: T - MIN });
    await t.fetch(new Request("https://ticker/ensure")); // arms the alarm for T (00:00, market)
    expect(f.alarm()).toBe(T);
    const ran: string[][] = [];
    // The alarm scheduled for 00:00 is delivered at 00:02:40 (queued behind a slow run, or a busy host).
    f.consume();
    vi.setSystemTime(T + 2 * MIN + 40_000);
    calls.length = 0;
    await t.alarm();
    ran.push([...calls]);
    // The next alarm fires at whatever time the handler armed.
    const next = f.alarm()!;
    f.consume();
    vi.setSystemTime(next);
    calls.length = 0;
    await t.alarm();
    ran.push([...calls]);
    expect(ran).toEqual([["prices", "liquidity"], ["superteam"]]);
  });

  it("an alarm that fires a moment before its scheduled time does not re-arm the same tick (no double run)", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    const scheduled = T + 5 * MIN; // 00:05, superteam
    f.consume();
    vi.useFakeTimers({ now: scheduled - 500 }); // 500 ms early (host clock skew)
    await t.alarm();
    expect(calls).toEqual(["superteam"]);
    expect(f.alarm()!).toBeGreaterThanOrEqual(scheduled + 5 * MIN);
  });

  it("a non-GET request also re-arms a broken ticker chain", async () => {
    let ensures = 0;
    const TICKER = { idFromName: (n: string) => n, get: () => ({ fetch: async () => { ensures++; return Response.json({ nextRun: "2026-12-15T00:05:00.000Z" }); } }) };
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p) };
    const r = await worker.fetch(new Request("https://x/events", { method: "POST" }), { DB: {}, TICKER } as never, ctx as never);
    await Promise.all(waits);
    expect(r.status).toBe(405);
    expect(ensures).toBeGreaterThan(0);
  });

  it("/health still answers promptly when the ticker never responds", async () => {
    const DB = { prepare: () => ({ first: async () => 1 }) };
    const TICKER = { idFromName: (n: string) => n, get: () => ({ fetch: () => new Promise<Response>(() => {}) }) };
    const timeout = new Promise<string>((res) => setTimeout(() => res("hung"), 3000));
    const res = await Promise.race([worker.fetch(new Request("https://x/health"), { DB, TICKER } as never), timeout]);
    expect(res).not.toBe("hung");
    expect(await (res as Response).json()).toMatchObject({ ok: true, nextCollectorRun: null });
  }, 10_000);
});
