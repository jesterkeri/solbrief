import { expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Counts every event handed to Date.parse inside the ranker is not available, so the cost is measured as
// the number of ranker passes via wall time with a margin of two orders of magnitude (the Workers limit is
// 10 ms CPU per invocation; this phone alone needs seconds).
it("a realistic spread of observation times inside the claim's delay does not make one phone cost seconds of CPU", async () => {
  const HOUR = 3_600_000;
  const T = Date.parse("2026-12-13T12:05:00.000Z");
  const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
  const { db, raw } = makeD1();
  const env = { DB: db } as unknown as Env;
  await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile } as never, new Date(T - HOUR));
  const ins = raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)");
  // 1000 followed-token events (the per-kind cap), 5% moves (never pushable), observed 24 h before the
  // reading, 10 ms apart: each one's freshness change point falls inside the 10 s between the readings.
  for (let i = 0; i < 999; i++) {
    const at = new Date(T - 24 * HOUR + i * 10).toISOString();
    ins.run(`m${i}`, "price_move", at, JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 5 }), null, null, at);
  }
  const at = new Date(T - HOUR).toISOString();
  ins.run("big", "price_move", at, JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 20 }), null, null, at);
  let reads = 0;
  const clock = () => new Date(reads++ < 2 ? T : T + 10_000); // start and claim at T, then 10 s later
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const m = JSON.parse(init.body as string);
    sent.push(...m.map((x: { data: { eventId: string } }) => x.data.eventId));
    return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) }));
  }) as unknown as typeof fetch;
  const t0 = performance.now();
  await sendPushes(env, clock, f);
  const ms = performance.now() - t0;
  expect(sent).toEqual(["big"]);
  expect(ms).toBeLessThan(500);
}, 120_000);

// Added with the fix: the same case counted, not timed: the check between the readings ranks nothing.
// Changed with Codex push r9 F1 (disclosed): the 12% case asserted that a phone whose check needed more
// than the run-wide cap of 25 rankings was sent nothing, the very behaviour r9 found starves a phone run
// after run. The cap is gone (ranker pushHolds checks exactly, with no ranking), so "big", the push at
// every millisecond between the readings, is now sent in both cases.
it("ps22c counted: the check between the readings ranks nothing, however many events change inside it", async () => {
  const { vi } = await import("vitest");
  const ranker = await import("../src/ranker");
  const HOUR = 3_600_000;
  const T = Date.parse("2026-12-13T12:05:00.000Z");
  const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
  const runWith = async (pct: number) => {
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile } as never, new Date(T - HOUR));
    const ins = raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)");
    for (let i = 0; i < 999; i++) {
      const at = new Date(T - 24 * HOUR + i * 10).toISOString();
      ins.run(`m${i}`, "price_move", at, JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: pct }), null, null, at);
    }
    const at = new Date(T - HOUR).toISOString();
    ins.run("big", "price_move", at, JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 20 }), null, null, at);
    let reads = 0;
    const sent: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const m = JSON.parse(init.body as string);
      sent.push(...m.map((x: { data: { eventId: string } }) => x.data.eventId));
      return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) }));
    }) as unknown as typeof fetch;
    const spy = vi.spyOn(ranker, "rank");
    await sendPushes(env, () => new Date(reads++ < 2 ? T : T + 10_000), f);
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    const left = (raw.prepare("SELECT COUNT(*) AS n FROM pushes").get() as { n: number }).n;
    return { sent, calls, left };
  };
  // 5% moves can never be pushed; "big" is sent, ranked only at the two readings.
  const small = await runWith(5);
  expect(small.sent).toEqual(["big"]);
  expect(small.calls).toBeLessThanOrEqual(2);
  // 12% moves qualify until their freshness ends inside the gap, but never beat "big": it is sent, its push
  // recorded, and still only the two readings are ranked.
  const many = await runWith(12);
  expect(many.sent).toEqual(["big"]);
  expect(many.left).toBe(1);
  expect(many.calls).toBeLessThanOrEqual(2);
});

// Added with the ps26 fix, when a run-wide cap of 25 rankings existed (removed with Codex push r9 F1; the
// case still holds: phone 1's push changes inside the gap, phone 2's does not): the cap is charged per ranking made. Phone 1 (registered first, so checked
// first) has 7 moves that become known inside the gap (21 times to check) and its push changes at the
// second; phone 2 has 2 qualifying moves whose freshness ends inside the gap (6 times). Charging all 21
// for phone 1 left 4 and released phone 2; charging the 2 made leaves 23 and phone 2 is sent.
it("a check that stops early charges only the rankings it made", async () => {
  const H = 3_600_000, T = Date.parse("2026-12-13T12:05:00.000Z");
  const { db, raw } = makeD1(); const env = { DB: db } as unknown as Env;
  await register(env, { token: "ExponentPushToken[abcdefghij1231]", profile: { followedTokens: ["AAA"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} } } as never, new Date(T - 2 * H));
  await register(env, { token: "ExponentPushToken[abcdefghij1232]", profile: { followedTokens: ["BBB"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} } } as never, new Date(T - H));
  const ins = raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)");
  const put = (id: string, tok: string, at: number, pct: number) => ins.run(id, "price_move", new Date(at).toISOString(), JSON.stringify({ token: tok }), JSON.stringify({ source: "coingecko", pctMove: pct }), null, null, new Date(at).toISOString());
  put("a_old", "AAA", T - 20 * H, 9);
  for (let i = 0; i < 7; i++) put(`a_new${i}`, "AAA", T + 5 * 60_000 + 1000 + i * 100, 20);
  put("b", "BBB", T - H, 20);
  put("b_far1", "BBB", T - 24 * H + 1000, 9);
  put("b_far2", "BBB", T - 24 * H + 2000, 9);
  let reads = 0;
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sent.push(...m.map((x: { data: { eventId: string } }) => x.data.eventId)); return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) })); }) as unknown as typeof fetch;
  await sendPushes(env, () => new Date(reads++ < 2 ? T : T + 10_000), f);
  expect(sent).toEqual(["b"]);
});
