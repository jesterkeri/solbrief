import { describe, expect, it } from "vitest";
import { register, unregister } from "../src/devices";
import { sendPushes, WINDOW_MS } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const legitProfile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const idleProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const tok = (kind: string, i: number) => `ExponentPushToken[${kind}${String(i).padStart(6, "0")}]`;

describe("adversary ps4: push rotation", () => {
  it("a stranger who keeps registering fresh tokens cannot starve registered phones of their turn", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    // 75 real phones, all checked an hour ago (they are in the rotation already).
    for (let i = 0; i < 75; i++) await register(env, { token: tok("legit", i), profile: legitProfile }, new Date(NOW.getTime() - 86_400_000));
    raw.prepare("UPDATE devices SET checked_at = ?").run(new Date(NOW.getTime() - 3_600_000).toISOString());
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)`)
      .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), NOW.toISOString());
    const sent = new Set<string>();
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { to: string }[];
      for (const m of msgs) sent.add(m.to);
      return new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    // Eight runs (4 hours). Before each run the stranger removes its 25 phones and registers 25 new tokens
    // (no proof of token ownership is needed). Fair rotation reaches all 75 real phones within 3 runs.
    for (let run = 0; run < 8; run++) {
      const at = new Date(NOW.getTime() + run * WINDOW_MS);
      for (let i = 0; i < 25; i++) {
        if (run > 0) await unregister(env, tok("evil", (run - 1) * 25 + i));
        await register(env, { token: tok("evil", run * 25 + i), profile: idleProfile }, at);
      }
      await sendPushes(env, at, f);
    }
    const legitPushed = [...sent].filter((t) => t.includes("legit")).length;
    expect(legitPushed).toBeGreaterThanOrEqual(50);
  });
});
