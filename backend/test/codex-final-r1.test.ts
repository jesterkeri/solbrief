import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register, sending, unregister } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Codex final r1: F2 (a new push token keeps the phone's alert history), F3 (the last 500 removals are kept, exactly).
const NOW = new Date("2026-12-14T12:10:00.000Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const tok = (s: string) => `ExponentPushToken[${s.padStart(12, "x")}]`;
const A = tok("a"), B = tok("b");
const profile = { followedTokens: ["JUP", "SOL"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const setup = () => {
  const { db, raw } = makeD1();
  const event = (token: string, pctMove: number, at = NOW) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
      .run(`pm_${token}`, "price_move", at.toISOString(), JSON.stringify({ token }), JSON.stringify({ source: "coingecko", pctMove }), at.toISOString());
  return { env: { DB: db } as Env, raw, event, pushes: () => raw.prepare("SELECT token, event_id, status FROM pushes ORDER BY event_id").all() };
};
const expo = (sent: string[], during: () => Promise<unknown> = async () => {}) => (async (_: string, init: RequestInit) => {
  const messages = JSON.parse(init.body as string) as { to: string; data: { eventId: string } }[];
  sent.push(...messages.map((m) => `${m.to} ${m.data.eventId}`));
  await during();
  return new Response(JSON.stringify({ data: messages.map(() => ({ status: "ok", id: "t" })) }));
}) as unknown as typeof fetch;

describe("Codex final r1", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it("F2: a phone with a new token is not alerted again within 30 minutes, nor ever about the same event", async () => {
    const { env, event } = setup();
    const sent: string[] = [];
    event("JUP", -40);
    await register(env, { token: A, profile }, NOW, 1);
    await sendPushes(env, NOW, expo(sent));
    expect(sent).toEqual([`${A} pm_JUP`]);
    expect(await register(env, { token: B, profile, replaces: A }, later(5), 2)).toBe("registered");
    event("SOL", -30, later(6));
    await sendPushes(env, later(25), expo(sent));
    expect(sent).toHaveLength(1);
    await sendPushes(env, later(31), expo(sent));
    expect(sent).toEqual([`${A} pm_JUP`, `${B} pm_SOL`]);
  });

  it("F2: an alert being sent while the token changes is settled under the new one", async () => {
    const { env, event, pushes } = setup();
    const sent: string[] = [];
    event("JUP", -40);
    await register(env, { token: A, profile }, NOW, 1);
    await sendPushes(env, NOW, expo(sent, async () => {
      await register(env, { token: B, profile, replaces: A }, NOW, 2);
      expect(await sending(env, B, NOW)).toBe(true);
    }));
    expect(pushes()).toEqual([{ token: B, event_id: "pm_JUP", status: "sent" }]);
    expect(await sending(env, B, NOW)).toBe(false);
  });

  it("F2: a late or refused replacement moves nothing", async () => {
    const { env, event, pushes } = setup();
    event("JUP", -40);
    await register(env, { token: A, profile }, NOW, 1);
    await sendPushes(env, NOW, expo([]));
    await unregister(env, B, NOW, 5);
    await register(env, { token: B, profile, replaces: A }, NOW, 4);
    await unregister(env, A, NOW, 6);
    await register(env, { token: B, profile, replaces: A }, NOW, 7);
    expect(pushes()).toEqual([{ token: A, event_id: "pm_JUP", status: "sent" }]);
  });

  it("F3: exactly 500 removals are kept, this one among them even when its time is the oldest", async () => {
    const { env, raw } = setup();
    for (let i = 0; i < 500; i++) raw.prepare("INSERT INTO device_changes (token, change, mark, off, changed_at) VALUES (?,1,'m',1,?)").run(tok(`n${i}`), later(1).toISOString());
    expect(await unregister(env, A, NOW, 3)).toBeNull();
    expect((raw.prepare("SELECT COUNT(*) AS n FROM device_changes").get() as { n: number }).n).toBe(500);
    expect(await register(env, { token: A, profile }, NOW, 2)).toEqual({ after: 3, registered: false });
  });
});
