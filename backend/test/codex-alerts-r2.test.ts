import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "../src/devices";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Codex push alerts r2: F1 and F5 (a late request never undoes a newer one), F2 (a removal is confirmed only once no
// alert is being sent), F6 (the event an alert names can always be read), F8 (a refused alert is reported).
const NOW = new Date("2026-12-14T12:00:00.000Z");
const A = "ExponentPushToken[aaaaaaaaaaaa]";
const follows = (...followedTokens: string[]) => ({ followedTokens, followedPools: [], holdings: {}, skills: [], declaredPackages: {} });
const call = (env: Env, method: string, change: number, profile = follows("JUP")) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(method === "POST" ? { token: A, profile } : { token: A }),
    headers: { "content-type": "application/json", "x-change": String(change) } }), env);
const setup = () => {
  const { db, raw } = makeD1();
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
    .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: -40 }), NOW.toISOString());
  const stored = () => raw.prepare("SELECT profile FROM devices").all().map((r) => JSON.parse(r.profile as string).followedTokens[0]);
  return { env: { DB: db } as Env, raw, stored };
};
const expo = (ticket: object, before = async () => {}) => (async (_u: string, init: RequestInit) => {
  await before();
  return new Response(JSON.stringify({ data: (JSON.parse(init.body as string) as unknown[]).map(() => ticket) }));
}) as unknown as typeof fetch;

describe("requests from one phone", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it("F1: a sign-up older than the removal is refused however late it arrives", async () => {
    const { env, stored } = setup();
    await call(env, "DELETE", 2);
    for (const later of [10 * 60_000 + 1000, 5 * 86_400_000]) {
      vi.setSystemTime(NOW.getTime() + later);
      expect((await call(env, "POST", 1)).status).toBe(409);
    }
    expect(stored()).toEqual([]);
  });

  it("F5: a late removal does not delete a newer sign-up, and late answers do not replace newer ones", async () => {
    const { env, stored } = setup();
    await call(env, "DELETE", 3);
    await call(env, "POST", 5, follows("SOL"));
    const off = await call(env, "DELETE", 2);
    expect([off.status, await off.json()]).toEqual([409, { error: "late", after: 5, registered: true }]);
    expect((await call(env, "POST", 4, follows("JUP"))).status).toBe(409);
    expect((await call(env, "POST", 5, follows("JUP"))).status).toBe(409);
    expect(stored()).toEqual(["SOL"]);
  });

  it("F2: a removal made while the alert is on its way to Expo is answered only after Expo has it", async () => {
    const { env, raw } = setup();
    await register(env, { token: A, profile: follows("JUP") }, NOW, 1);
    const order: string[] = [];
    let off: Promise<unknown> = Promise.resolve();
    const sent = await sendPushes(env, NOW, expo({ status: "ok", id: "t" }, async () => {
      off = call(env, "DELETE", 2).then((r) => order.push(`removed ${r.status}`));
      await new Promise((r) => setTimeout(r, 700));
      order.push("expo has it");
    }));
    await off;
    expect(sent).toBe(1);
    expect(order).toEqual(["expo has it", "removed 200"]);
    expect(raw.prepare("SELECT 1 FROM devices").all()).toEqual([]);
  });

  it("F2: a claim left by a run that stopped holds the answer back only while that run could still send", async () => {
    const { env, raw } = setup();
    raw.prepare("INSERT INTO pushes (token, event_id, push_id, sent_at, status) VALUES (?,?,?,?,'claimed')").run(A, "pm_x", "p", NOW.toISOString());
    vi.setSystemTime(NOW.getTime() + 15 * 60_000);
    expect((await call(env, "DELETE", 1)).status).toBe(200);
  });

  it("F8: the next registration says Expo refused the last alert, until one goes through or a day passes", async () => {
    const { env } = setup();
    await register(env, { token: A, profile: follows("JUP") }, NOW, 1);
    await sendPushes(env, NOW, expo({ status: "error", message: "no", details: { error: "InvalidCredentials" } }));
    expect(await (await call(env, "POST", 2)).json()).toEqual({ ok: true, lastAlertFailed: true });
    vi.setSystemTime(NOW.getTime() + 25 * 60 * 60_000);
    expect(await (await call(env, "POST", 3)).json()).toEqual({ ok: true, lastAlertFailed: false });
  });
});

describe("F6: GET /events?id=", () => {
  const get = (env: Env, q: string) => worker.fetch(new Request(`https://x/events?${q}`), env);
  it("gives a stored event no brief shows any more, 404 for one it never had, 400 for anything else", async () => {
    const { env, raw } = setup();
    raw.prepare("UPDATE events SET observed_at = '2026-01-01T00:00:00.000Z'").run();
    const res = await get(env, "id=pm_jup");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ event: { id: "pm_jup", type: "price_move", subject: { token: "JUP" } } });
    expect((await get(env, "id=pm_none")).status).toBe(404);
    for (const q of ["id=", "id=a%20b", "id=pm_jup&limit=5", "id=pm_jup&id=pm_jup", `id=${"a".repeat(65)}`]) expect((await get(env, q)).status).toBe(400);
  });
});
