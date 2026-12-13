import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const TOKEN = "ExponentPushToken[abcdefghij1234]";
const HOUR = 3_600_000, MIN = 60_000;

describe("adversary ps20: the ranker's judgement at the moment the claim runs", () => {
  it("an opportunity whose score dips below the bar between the two readings is not pushed", async () => {
    // The Codex r8 argument: "pushable at both readings, so pushable when the claim ran" holds only when a
    // score never rises. An opportunity's deadline points rise as the deadline nears while its freshness
    // points fall, so with 3 skills (fit 20) the score has a V with its low point where freshness reaches
    // 0 (age 24 h). Here the low point is 62.99, under the bar of 63, and the readings straddle it.
    const K = new Date("2026-12-13T12:00:00Z");           // the moment the claim statement runs in D1
    const t1 = new Date(K.getTime() - 3 * MIN), t2 = new Date(K.getTime() + 5 * MIN);
    const ev: Event = {
      id: "op_dip", type: "opportunity", observedAt: new Date(K.getTime() - 24 * HOUR).toISOString(),
      subject: { listingSlug: "dip" }, evidence: { source: "superteam", title: "Dip" },
      deadline: new Date(K.getTime() + 60.072 * HOUR).toISOString(), requirements: { skills: ["a", "b", "c"] },
    };
    const profile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["a", "b", "c"], declaredPackages: {} };
    const user = { ...profile, pushedEventIds: [] };
    // Preconditions: pushable at both readings, not at K.
    expect(rank(user, [ev], t1).push?.id).toBe("op_dip");
    expect(rank(user, [ev], t2).push?.id).toBe("op_dip");
    expect(rank(user, [ev], K).push).toBeUndefined();

    const { db, raw } = makeD1();
    let cur = t1;
    const timed = {
      prepare: db.prepare.bind(db),
      batch: async (list: { __b?: { sql: string } }[]) => {
        const isClaim = /INSERT OR IGNORE INTO pushes/.test(list[0]?.__b?.sql ?? "");
        if (isClaim) cur = K;
        const r = await (db.batch as (l: unknown) => Promise<unknown>)(list);
        if (isClaim) cur = t2;
        return r;
      },
    };
    const env = { DB: timed } as unknown as Env;
    await register({ DB: db } as Env, { token: TOKEN, profile }, new Date(t1.getTime() - HOUR));
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(ev.id, ev.type, ev.observedAt, JSON.stringify(ev.subject), JSON.stringify(ev.evidence), ev.deadline!, JSON.stringify(ev.requirements), ev.observedAt);
    const sent: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string);
      for (const m of msgs) sent.push(m.data.eventId);
      return new Response(JSON.stringify({ data: msgs.map((_: unknown, i: number) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    await sendPushes(env, () => cur, f);
    expect(sent).toEqual([]); // the ranker would not push it at K, when the claim ran
  });
});

// Added with the fix (pass ps20c's suspicion): a near-tie that flips just before another event's deadline.
// The price move A leads at the claim reading; its freshness falls, so the old listing B (constant score in
// its last day) leads in the final seconds before its deadline, which then passes before the check reading.
// Both readings, and the deadline instant itself, rank A first; only the millisecond before the deadline
// shows B. The claim may have run then, so nothing is sent.
it("a lead that changes just before a deadline inside the claim's delay is seen from both sides of that deadline", async () => {
  const { makeD1 } = await import("./support/d1");
  const { register } = await import("../src/devices");
  const { sendPushes } = await import("../src/push");
  const { rank } = await import("../src/ranker");
  const H = 3_600_000;
  const t1 = Date.parse("2026-12-13T12:05:00.000Z");
  const dl = t1 + 50_000, t2 = t1 + 100_000;
  const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["a", "b", "c"], declaredPackages: {} };
  const B = { id: "b_listing", type: "opportunity", observedAt: new Date(t1 - 30 * H).toISOString(), subject: { listingSlug: "b" }, deadline: new Date(dl).toISOString(),
    evidence: { source: "superteam", title: "B" }, requirements: { skills: ["a", "b", "c"], region: ["Global"] } } as any;
  const A = (ageMs: number) => ({ id: "a_move", type: "price_move", observedAt: new Date(t1 - ageMs).toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 11.43 } }) as any;
  const top = (ageMs: number, at: number) => rank({ ...profile, pushedEventIds: [] } as never, [A(ageMs), B], new Date(at)).push?.id;
  // The largest age (ms) at which A still leads at t1.
  let lo = 1 * H, hi = 23 * H;
  expect(top(lo, t1)).toBe("a_move");
  expect(top(hi, t1)).toBe("b_listing");
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (top(mid, t1) === "a_move") lo = mid; else hi = mid; }
  const age = lo - 20_000; // A leads by about 20 s of freshness at t1, so B leads from about t1 + 20 s
  expect(top(age, t1)).toBe("a_move");
  expect(top(age, dl - 1)).toBe("b_listing");
  expect(top(age, dl)).toBe("a_move");
  expect(top(age, t2)).toBe("a_move");
  const { db, raw } = makeD1(); const env = { DB: db } as any;
  await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile } as never, new Date(t1 - H));
  for (const e of [A(age), B]) raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
  let now = t1;
  const batch = db.batch.bind(db);
  (db as any).batch = async (stmts: any[]) => { if (stmts.some((s) => String(s.__b.sql).includes("INSERT OR IGNORE INTO pushes"))) { const r = await batch(stmts); now = t2; return r; } return batch(stmts); };
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sent.push(...m.map((x: any) => x.data.eventId)); return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) })); }) as typeof fetch;
  await sendPushes(env, () => new Date(now), f);
  expect(sent).toEqual([]);
});
