import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "../src/devices";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Codex push alerts r1, F1 and F3: what DELETE /devices promises once it has answered.
const NOW = new Date("2026-12-14T12:00:00.000Z");
const A = "ExponentPushToken[aaaaaaaaaaaa]", B = "ExponentPushToken[bbbbbbbbbbbb]", C = "ExponentPushToken[cccccccccccc]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const call = (env: Env, method: string, token: string, change?: number) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(method === "POST" ? { token, profile } : { token }),
    headers: { "content-type": "application/json", ...(change === undefined ? {} : { "x-change": String(change) }) } }), env);

describe("a removed phone stays removed", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());
  const setup = () => {
    const { db, raw } = makeD1();
    const held = () => raw.prepare("SELECT token FROM devices ORDER BY token").all().map((r) => r.token);
    return { env: { DB: db } as Env, held, raw };
  };

  it("a registration the app made before the removal, arriving after it, does not bring the phone back; a later one does", async () => {
    const { env, held } = setup();
    expect((await call(env, "DELETE", A, 2000)).status).toBe(200);
    expect((await call(env, "POST", A, 1000)).status).toBe(409);
    expect(held()).toEqual([]);
    expect((await call(env, "POST", B, 1000)).status).toBe(200); // another phone is not affected
    expect((await call(env, "POST", A, 3000)).status).toBe(200);
    expect(held()).toEqual([A, B]);
  });

  it("the numbers of registered phones and of the last 500 others are kept", async () => {
    const { env, raw } = setup();
    await call(env, "POST", C, 1);
    await call(env, "DELETE", A, 1);
    for (let i = 0; i < 500; i++) {
      vi.setSystemTime(NOW.getTime() + (i + 1) * 1000);
      await call(env, "DELETE", `ExponentPushToken[stranger${i}]`, 1);
    }
    const kept = raw.prepare("SELECT token FROM device_changes").all().map((r) => r.token);
    expect([kept.length, kept.includes(C), kept.includes(A), kept.includes("ExponentPushToken[stranger0]")]).toEqual([501, true, false, true]);
  });

  it("when full, only a phone unused for 30 days gives its place, the oldest first, and a late request takes none", async () => {
    const { env, held } = setup();
    for (let i = 0; i < 100; i++) {
      vi.setSystemTime(NOW.getTime() + i * 86_400_000);
      await call(env, "POST", `ExponentPushToken[phone${String(i).padStart(3, "0")}]`, 1);
    }
    const day = (n: number) => vi.setSystemTime(NOW.getTime() + n * 86_400_000 + 1);
    day(29);
    expect((await call(env, "POST", A, 2)).status).toBe(503);
    expect(held().length).toBe(100);
    day(100);
    expect((await call(env, "POST", A, 1)).status).toBe(409);
    expect(held().length).toBe(100);
    expect((await call(env, "POST", A, 3)).status).toBe(200);
    expect([held().length, held().includes(A), held().includes("ExponentPushToken[phone000]"), held().includes("ExponentPushToken[phone001]")]).toEqual([100, true, false, true]);
  });

  it("a phone removed after its alert was claimed is not sent to, another claimed phone still is", async () => {
    const { env, raw } = setup();
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
      .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: -40 }), NOW.toISOString());
    for (const token of [A, B]) await register(env, { token, profile }, NOW);
    // The user turns alerts off between the claim and the request to Expo.
    const real = env.DB.batch.bind(env.DB);
    env.DB.batch = (async (list: D1PreparedStatement[]) => {
      const out = await real(list);
      if (raw.prepare("SELECT 1 FROM pushes WHERE token = ? AND status = 'claimed'").get(A) && raw.prepare("SELECT 1 FROM devices WHERE token = ?").get(A)) {
        raw.prepare("DELETE FROM devices WHERE token = ?").run(A);
      }
      return out;
    }) as typeof env.DB.batch;
    const sent: { to: string; title: string }[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { to: string; title: string }[];
      sent.push(...msgs);
      return new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    expect(await sendPushes(env, NOW, f)).toBe(1);
    expect(sent.map((m) => [m.to, m.title])).toEqual([[B, "JUP is down 40% in 24 h"]]);
    // Nothing reached A, so the event is not marked as sent to it.
    expect(raw.prepare("SELECT token, status FROM pushes").all()).toEqual([{ token: B, status: "sent" }]);
  });
});
