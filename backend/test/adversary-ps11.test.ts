import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const T0 = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
const fetchOk = (async (_u: string, init: RequestInit) => ok(JSON.parse(init.body as string))) as unknown as typeof fetch;

describe("adversary ps11: a backwards claim reading is a backwards step (spec 3)", () => {
  it("claim read earlier than the run's start read stores claim + 15 min, so the phone stays blocked until claim + 45", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    await register(env, { token: TOKEN, profile }, T0);
    const e: Event = { id: "pm_jup", type: "price_move", observedAt: T0.toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } };
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), null, null, e.observedAt);
    // start read 12:05:00, claim read 11:55:00 (earlier than a reading already taken), read after the send 12:05:30
    const reads = [T0.getTime(), T0.getTime() - 600_000, T0.getTime() + 30_000];
    let i = 0;
    const clock = () => new Date(reads[Math.min(i++, reads.length - 1)]!);
    expect(await sendPushes(env, clock, fetchOk)).toBe(1);
    const row = raw.prepare("SELECT sent_at FROM pushes").get() as { sent_at: string };
    expect(row.sent_at).toBe(new Date(T0.getTime() + 15 * 60_000).toISOString());
    // The consequence the name claims (Codex push r5 F1): a second eligible event is held back until
    // claim + 45 min and sent just after.
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run("pm_jup2", "price_move", T0.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 30 }), null, null, T0.toISOString());
    expect(await sendPushes(env, new Date(T0.getTime() + 45 * 60_000 - 1_000), fetchOk)).toBe(0);
    expect(await sendPushes(env, new Date(T0.getTime() + 45 * 60_000 + 1_000), fetchOk)).toBe(1);
  });
});
