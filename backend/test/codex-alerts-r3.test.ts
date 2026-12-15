import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DEVICES, register } from "../src/devices";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Codex push alerts r3: F1 (a request with no number never undoes a numbered one), F2 (Expo's answer about an earlier
// sign-up does not delete a newer one), F3 and F11 (a new push token of the same phone), F8 (an alert left half sent).
const NOW = new Date("2026-12-14T12:00:00.000Z");
const tok = (s: string) => `ExponentPushToken[${s.padStart(12, "x")}]`;
const A = tok("a"), B = tok("b");
const follows = (...followedTokens: string[]) => ({ followedTokens, followedPools: [], holdings: {}, skills: [], declaredPackages: {} });
const call = (env: Env, method: string, body: object, change?: number) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(body),
    headers: { "content-type": "application/json", ...(change === undefined ? {} : { "x-change": String(change) }) } }), env);
const on = (env: Env, token: string, change?: number, more: object = {}) => call(env, "POST", { token, profile: follows("JUP"), ...more }, change);
const setup = () => {
  const { db, raw } = makeD1();
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
    .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: -40 }), NOW.toISOString());
  return { env: { DB: db } as Env, raw, phones: () => raw.prepare("SELECT token, profile FROM devices ORDER BY token").all() as { token: string; profile: string }[] };
};
const gone = (before: () => Promise<unknown>) => (async () => {
  await before();
  return new Response(JSON.stringify({ data: [{ status: "error", message: "gone", details: { error: "DeviceNotRegistered" } }] }));
}) as unknown as typeof fetch;

describe("Codex alerts r3", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it("F1: a request with no number changes nothing for a phone that numbers its own", async () => {
    const { env, phones } = setup();
    await on(env, A, 1);
    await call(env, "DELETE", { token: A }, 2);
    expect((await on(env, A)).status).toBe(409);
    expect(phones()).toEqual([]);
    await on(env, A, 3);
    expect((await call(env, "DELETE", { token: A })).status).toBe(409);
    expect(phones()).toHaveLength(1);
    // With no numbered history it is applied as it comes.
    expect((await on(env, B)).status).toBe(200);
    expect((await call(env, "DELETE", { token: B })).status).toBe(200);
    expect(phones()).toHaveLength(1);
  });

  it("F2: answers saved while Expo was calling the earlier sign-up gone are kept", async () => {
    const { env, phones } = setup();
    await register(env, { token: A, profile: follows("JUP") }, new Date(NOW.getTime() - 1000), 1);
    await sendPushes(env, NOW, gone(() => register(env, { token: A, profile: follows("SOL") }, NOW, 2))).catch(() => 0);
    expect(phones().map((p) => JSON.parse(p.profile).followedTokens)).toEqual([["SOL"]]);
  });

  it("F2: a phone that did not sign up again is still removed", async () => {
    const { env, phones } = setup();
    await register(env, { token: A, profile: follows("JUP") }, NOW, 1);
    await sendPushes(env, NOW, gone(async () => {})).catch(() => 0);
    expect(phones()).toEqual([]);
  });

  it("F3: a new token does not bring back a phone that was turned off; one that was not turned off moves over", async () => {
    const { env, phones } = setup();
    await on(env, A, 1);
    await call(env, "DELETE", { token: A }, 2);
    const back = await on(env, B, 2, { replaces: A });
    expect([back.status, await back.json()]).toEqual([409, { error: "late", after: 2, registered: false }]);
    expect(phones()).toEqual([]);
    await on(env, A, 3);
    expect((await on(env, B, 4, { replaces: A })).status).toBe(200);
    expect(phones().map((p) => p.token)).toEqual([B]);
    // Expo called the old token gone: nobody turned it off.
    const second = setup();
    await on(second.env, A, 1);
    second.raw.prepare("DELETE FROM devices").run();
    expect((await on(second.env, B, 2, { replaces: A })).status).toBe(200);
    expect((await on(second.env, B, 3, { replaces: "x" })).status).toBe(400);
  });

  it("F11: a phone with a new token keeps its place when alerts are full", async () => {
    const { env, phones } = setup();
    for (let i = 0; i < MAX_DEVICES; i++) await on(env, tok(String(i)), 1);
    expect((await on(env, B, 2)).status).toBe(503);
    expect((await on(env, B, 3, { replaces: tok("7") })).status).toBe(200);
    expect(phones()).toHaveLength(MAX_DEVICES);
  });

  it("F8: an alert whose run stopped after claiming it is reported, once that run cannot still be sending", async () => {
    const { env, raw } = setup();
    await on(env, A, 1);
    raw.prepare("INSERT INTO pushes (token, event_id, push_id, sent_at, status) VALUES (?,?,?,?,'claimed')").run(A, "pm_jup", "p", NOW.toISOString());
    expect(await (await on(env, A, 2)).json()).toMatchObject({ lastAlertFailed: false });
    vi.setSystemTime(NOW.getTime() + 16 * 60_000);
    expect(await (await on(env, A, 3)).json()).toMatchObject({ lastAlertFailed: true });
  });
});
