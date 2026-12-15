import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import { runCollector } from "../src/runner";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

describe("adversary ps5: push run outcome", () => {
  it("a run in which Expo is down and every claimed push failed is recorded as an error run (ok=0), like the other collectors", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    await register(env, { token: TOKEN, profile }, NOW);
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), null, null, NOW.toISOString());
    const down = (async () => new Response("unavailable", { status: 503 })) as unknown as typeof fetch;
    await runCollector(env, "push", () => sendPushes(env, NOW, down));
    expect(raw.prepare("SELECT status FROM pushes").all()).toEqual([{ status: "failed" }]);
    expect(raw.prepare("SELECT ok FROM collector_runs WHERE collector = 'push'").get()).toEqual({ ok: 0 });
  });
});
