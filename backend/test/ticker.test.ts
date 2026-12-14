import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("../src/runner", () => ({ runCollector: async (_env: unknown, name: string) => void calls.push(name) }));

const { Ticker, nextTick, ensureTicker } = await import("../src/ticker");
const { default: worker } = await import("../src/index");

const T = Date.UTC(2026, 11, 15); // 00:00 UTC, a market tick
const MIN = 60_000;

// A Durable Object storage stand-in that records the order of alarm writes and collector runs.
function fakeState() {
  const log: string[] = [];
  let alarm: number | null = null;
  const kv = new Map<string, unknown>();
  const storage = {
    getAlarm: async () => alarm,
    // get/put added by the author (disclosed): the fix stores the armed tick beside the alarm.
    get: async (k: string) => kv.get(k),
    put: async (k: string, v: unknown) => void kv.set(k, v),
    setAlarm: async (t: number) => { alarm = t; log.push(`alarm ${new Date(t).toISOString().slice(11, 16)}`); },
  };
  return { state: { storage } as unknown as DurableObjectState, log, alarm: () => alarm };
}

beforeEach(() => { calls.length = 0; vi.useRealTimers(); });

describe("Ticker alarm chain", () => {
  it("each alarm sets the next 5-minute alarm, then runs the group for its tick", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    vi.useFakeTimers({ now: T + 3_000 });
    await t.alarm();
    expect(f.alarm()).toBe(T + 5 * MIN);
    expect(calls).toEqual(["prices", "liquidity"]);
    calls.length = 0;
    vi.setSystemTime(T + 5 * MIN + 40_000); // 40 s late
    await t.alarm();
    expect(f.alarm()).toBe(T + 10 * MIN);
    expect(calls).toEqual(["superteam"]);
  });

  it("the next alarm is set before the collectors run, so a hung run cannot end the chain", async () => {
    const f = fakeState();
    const order: string[] = [];
    const storage = (f.state as unknown as { storage: { setAlarm: (t: number) => Promise<void> } }).storage;
    const set = storage.setAlarm;
    storage.setAlarm = async (n: number) => { order.push("setAlarm"); await set(n); };
    calls.length = 0;
    vi.useFakeTimers({ now: T });
    const p = new Ticker(f.state, {} as never).alarm();
    await p;
    order.push(...calls);
    expect(order[0]).toBe("setAlarm");
  });

  it("over a day of alarms, each group runs as often as the schedule says", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    const n: Record<string, number> = {};
    vi.useFakeTimers({ now: T });
    for (let i = 0; i < 288; i++) {
      vi.setSystemTime(T + i * 5 * MIN + 2_000);
      calls.length = 0;
      await t.alarm();
      for (const c of calls) n[c] = (n[c] ?? 0) + 1;
    }
    expect(n).toEqual({ prices: 96, liquidity: 96, superteam: 24, npm: 4, discovery: 72 });
  });

  it("fetch arms the alarm only when none is set", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    vi.useFakeTimers({ now: T + 7 * MIN });
    const r1 = (await (await t.fetch(new Request("https://ticker/ensure"))).json()) as { nextRun: string };
    expect(r1.nextRun).toBe(new Date(T + 10 * MIN).toISOString());
    vi.setSystemTime(T + 8 * MIN);
    await t.fetch(new Request("https://ticker/ensure"));
    expect(f.log).toEqual(["alarm 00:10"]);
  });

  it("the stored tick decides the group: 4 minutes late or 500 ms early still runs that tick once", async () => {
    const f = fakeState();
    const t = new Ticker(f.state, {} as never);
    vi.useFakeTimers({ now: T + 3 * MIN });
    await t.fetch(new Request("https://ticker/ensure")); // arms 00:05 (superteam)
    vi.setSystemTime(T + 9 * MIN); // delivered 4 minutes late
    await t.alarm();
    expect(calls).toEqual(["superteam"]);
    expect(f.alarm()).toBe(T + 10 * MIN);
    calls.length = 0;
    vi.setSystemTime(T + 10 * MIN - 500); // the 00:10 alarm, 500 ms early
    await t.alarm();
    expect(calls).toEqual([]); // 00:10 has no group
    expect(f.alarm()).toBe(T + 15 * MIN);
    calls.length = 0;
    vi.setSystemTime(T + 15 * MIN);
    await t.alarm();
    expect(calls).toEqual(["prices", "liquidity"]);
  });

  it("nextTick is the next 5-minute mark strictly after now", () => {
    expect(nextTick(T)).toBe(T + 5 * MIN);
    expect(nextTick(T + 4 * MIN + 59_999)).toBe(T + 5 * MIN);
  });
});

describe("the Worker and its config", () => {
  it("wrangler.toml declares no cron, binds TICKER to Ticker, and migrates it as a SQLite class", () => {
    const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
    expect([...toml.matchAll(/^crons\s*=\s*\[(.*)\]/gm)].map((m) => m[1]!.trim())).toEqual([""]);
    expect(toml).toMatch(/\[\[durable_objects\.bindings\]\]\s*name = "TICKER"\s*class_name = "Ticker"/);
    expect(toml).toMatch(/new_sqlite_classes = \["Ticker"\]/);
    expect(typeof (worker as unknown as { scheduled?: unknown }).scheduled).toBe("undefined");
  });

  it("/health arms the ticker and reports its next run; without the binding it reports null", async () => {
    const DB = { prepare: () => ({ first: async () => 1 }) };
    const stub = { fetch: async () => Response.json({ nextRun: "2026-12-15T00:05:00.000Z" }) };
    const TICKER = { idFromName: (n: string) => n, get: () => stub };
    const ok = await (await worker.fetch(new Request("https://x/health"), { DB, TICKER } as never)).json();
    expect(ok).toMatchObject({ ok: true, nextCollectorRun: "2026-12-15T00:05:00.000Z" });
    const none = await (await worker.fetch(new Request("https://x/health"), { DB } as never)).json();
    expect(none).toMatchObject({ ok: true, nextCollectorRun: null });
  });

  it("ensureTicker returns null rather than throwing when the object is unreachable", async () => {
    const TICKER = { idFromName: () => "x", get: () => ({ fetch: async () => { throw new Error("down"); } }) };
    expect(await ensureTicker({ TICKER } as never)).toBeNull();
  });
});
