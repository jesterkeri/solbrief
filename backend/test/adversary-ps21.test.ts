import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const POOL = "P".repeat(44);

describe("adversary ps21: push text", () => {
  it("a withdrawal pushed because the phone follows the TOKEN (no pool followed) does not claim a pool the user follows", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    await register(env, { token: TOKEN, profile: { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} } }, new Date(NOW.getTime() - 3_600_000));
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run("lw_a", "liquidity_withdrawal", NOW.toISOString(), JSON.stringify({ token: "JUP", pool: POOL }), JSON.stringify({ source: "coingecko", amountUsd: 100_000 }), null, null, NOW.toISOString());
    const sent: { title: string; body: string }[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string);
      sent.push(...msgs);
      return new Response(JSON.stringify({ data: msgs.map((_: unknown, i: number) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    expect(await sendPushes(env, NOW, f)).toBe(1);
    expect(sent[0]!.body).toContain("You follow JUP");
    expect(sent[0]!.title).not.toMatch(/pool you follow/i);
  });
});

// Added with the CPU change (adversary ps21c): change points are computed once per event per run, and not
// at all when the claim returns within a millisecond of the claim reading.
it("change points are computed once per event, and not at all when no time lies between the readings", async () => {
  const ranker = await import("../src/ranker");
  const { vi } = await import("vitest");
  const { makeD1 } = await import("./support/d1");
  const { register } = await import("../src/devices");
  const { sendPushes } = await import("../src/push");
  const t1 = Date.parse("2026-12-13T12:05:00.000Z");
  const { db, raw } = makeD1(); const env = { DB: db } as any;
  for (let i = 0; i < 5; i++) await register(env, { token: `ExponentPushToken[abcdefghij12${i}x]`, profile: { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} } } as never, new Date(t1 - 3_600_000));
  for (let i = 0; i < 40; i++) raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(`m${i}`, "price_move", new Date(t1 - (i + 1) * 60_000).toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 9 + i / 10 }), null, null, new Date(t1).toISOString());
  const f = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) })); }) as typeof fetch;
  // A fixed clock: the claim returns at the claim reading, so no change point is needed.
  const none = vi.spyOn(ranker, "changePoints");
  let sentFixed = 0;
  await sendPushes(env, new Date(t1), (async (u: string, init: RequestInit) => { sentFixed += JSON.parse(init.body as string).length; return f(u, init); }) as typeof fetch);
  expect(sentFixed).toBe(5);
  expect(none.mock.calls.length).toBe(0);
  none.mockRestore();
  // Same run with the clock 2 s later after the claim: points are needed, computed once per event (40).
  const { db: db2, raw: raw2 } = makeD1(); const env2 = { DB: db2 } as any;
  for (let i = 0; i < 5; i++) await register(env2, { token: `ExponentPushToken[abcdefghij12${i}x]`, profile: { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} } } as never, new Date(t1 - 3_600_000));
  for (let i = 0; i < 40; i++) raw2.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(`m${i}`, "price_move", new Date(t1 - (i + 1) * 60_000).toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 9 + i / 10 }), null, null, new Date(t1).toISOString());
  const cp = vi.spyOn(ranker, "changePoints");
  let reads = 0;
  await sendPushes(env2, () => new Date(t1 + (reads++ >= 2 ? 2000 : 0)), f);
  expect(cp.mock.calls.length).toBeGreaterThan(0);
  expect(cp.mock.calls.length).toBeLessThanOrEqual(40);
  cp.mockRestore();
});
