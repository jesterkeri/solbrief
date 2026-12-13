import { describe, expect, it } from "vitest";
import { register, unregister } from "../src/devices";
import { sendPushes, WINDOW_MS } from "../src/push";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const tok = (i: number) => `ExponentPushToken[device${String(i).padStart(6, "0")}]`;
const profile = { followedTokens: ["JUP", "BONK"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

function setup() {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const addRow = (id: string, type: string, subject: string, evidence: string) =>
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)`)
      .run(id, type, NOW.toISOString(), subject, evidence, NOW.toISOString());
  const addMove = (id: string, token: string, pct: number) =>
    addRow(id, "price_move", JSON.stringify({ token }), JSON.stringify({ source: "coingecko", pctMove: pct }));
  return { env, raw, addRow, addMove };
}
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
function expo(reply: (n: number, msgs: { to: string; data: { eventId: string } }[]) => Response) {
  const calls: { to: string; eventId: string }[][] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const msgs = JSON.parse(init.body as string);
    calls.push(msgs.map((m: { to: string; data: { eventId: string } }) => ({ to: m.to, eventId: m.data.eventId })));
    return reply(calls.length, msgs);
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("adversary ps1: push sender", () => {
  it("DELETE then register again does not give a phone a second push inside the same window", async () => {
    const { env, addMove } = setup();
    await register(env, { token: tok(1), profile }, NOW);
    addMove("pm_jup", "JUP", 40);
    addMove("pm_bonk", "BONK", 30);
    const x = expo((_n, m) => ok(m));
    expect(await sendPushes(env, NOW, x.f)).toBe(1);
    await unregister(env, tok(1));
    await register(env, { token: tok(1), profile }, new Date(NOW.getTime() + 60_000));
    await sendPushes(env, new Date(NOW.getTime() + 120_000), x.f);
    expect(x.calls.flat().filter((c) => c.to === tok(1))).toHaveLength(1);
  });

  // Changed after ps1's fix: a run now ranks at most PHONES_PER_RUN (25) phones, so it sends one Expo
  // batch; "later batches" are the next run's phones. The run must still finish, record the failure,
  // and the next run must still send.
  it("one Expo reply whose JSON is null does not stop the run or the phones after it", async () => {
    const { env, raw, addMove } = setup();
    for (let i = 0; i < 30; i++) await register(env, { token: tok(i), profile }, NOW);
    addMove("pm_jup", "JUP", 40);
    // first request: 200 with body "null" (valid JSON, wrong shape); later requests fine
    const x = expo((n, m) => (n === 1 ? new Response("null") : ok(m)));
    // Changed after adversary ps5: with no usable Expo reply the run is an error run; the rows are still written.
    await expect(sendPushes(env, NOW, x.f)).rejects.toThrow("upstream");
    expect(raw.prepare("SELECT COUNT(*) AS n FROM pushes WHERE status = 'claimed'").get()).toEqual({ n: 0 });
    await expect(sendPushes(env, new Date(NOW.getTime() + 60_000), x.f)).resolves.toBe(5);
    expect(x.calls).toHaveLength(2);
  });

  it("one event row with a null subject does not stop pushes to every phone", async () => {
    const { env, addRow, addMove } = setup();
    await register(env, { token: tok(1), profile }, NOW);
    addRow("pm_bad", "price_move", "null", JSON.stringify({ pctMove: 40 }));
    addMove("pm_jup", "JUP", 40);
    const x = expo((_n, m) => ok(m));
    await expect(sendPushes(env, NOW, x.f)).resolves.toBe(1);
    expect(x.calls.flat().map((c) => c.eventId)).toEqual(["pm_jup"]);
  });

  it("one event row with a non-string token does not stop pushes to every phone", async () => {
    const { env, addRow, addMove } = setup();
    await register(env, { token: tok(1), profile }, NOW);
    addRow("pm_bad", "price_move", JSON.stringify({ token: 5 }), JSON.stringify({ pctMove: 40 }));
    addMove("pm_jup", "JUP", 40);
    const x = expo((_n, m) => ok(m));
    await expect(sendPushes(env, NOW, x.f)).resolves.toBe(1);
  });

  it("a phone deleted after the sender read the device list is not pushed", async () => {
    const { env, raw, addMove } = setup();
    await register(env, { token: tok(1), profile }, NOW);
    addMove("pm_jup", "JUP", 40);
    const real = env.DB;
    let done = false;
    env.DB = {
      prepare: (sql: string) => {
        const st = real.prepare(sql) as unknown as { all: () => Promise<unknown>; bind: (...a: unknown[]) => unknown };
        if (!done && /FROM devices/.test(sql)) {
          const wrap = (s: typeof st): unknown => ({ ...s, bind: (...a: unknown[]) => wrap(s.bind(...a) as typeof st),
            all: async () => { const r = await s.all(); done = true; raw.exec("DELETE FROM devices"); return r; } });
          return wrap(st);
        }
        return st;
      },
      batch: (l: unknown[]) => real.batch(l as never),
    } as unknown as D1Database;
    const x = expo((_n, m) => ok(m));
    await sendPushes(env, NOW, x.f);
    expect(x.calls.flat()).toHaveLength(0);
  });
});
