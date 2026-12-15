import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

describe("adversary ps14: rows left by the earlier version", () => {
  // Before commit 1623c2c a phone was stored under the spelling it registered with. The sender now
  // normalizes the token it reads to "ExponentPushToken[", so the claim (WHERE devices.token = ?1) finds
  // no such row and the phone is never pushed, yet keeps the front of the queue every run.
  it("a phone stored as ExpoPushToken[...] by the earlier version is still pushed", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    raw.prepare("INSERT INTO devices (token, profile, registered_at, updated_at) VALUES (?,?,?,?)")
      .run("ExpoPushToken[abcdefghij1234]", JSON.stringify(profile), "2026-12-13T10:00:00.000Z", "2026-12-13T10:00:00.000Z");
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), null, null, NOW.toISOString());
    const calls: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { to: string }[];
      calls.push(...msgs.map((m) => m.to));
      return new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    await sendPushes(env, NOW, f);
    expect(calls).toHaveLength(1);
  });
});

describe("ps14 fix: a phone whose claim keeps failing never holds the front of the queue", () => {
  it("26 phones, one whose chosen event carries a past deadline on a price move: that phone still pushes, and the 25 others are all served within two runs", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const now = new Date("2026-12-13T12:05:00Z");
    const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
    const tokens = Array.from({ length: 26 }, (_, i) => `ExponentPushToken[phone${String(i).padStart(2, "0")}abcdef]`);
    for (const [i, token] of tokens.entries()) await register(env, { token, profile }, new Date(Date.parse("2026-12-13T11:00:00Z") + i * 1000));
    raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run("jup", "price_move", now.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), "2026-12-01T00:00:00.000Z", null, now.toISOString());
    const sent = new Set<string>();
    const fetcher = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { to: string }[];
      for (const m of msgs) sent.add(m.to);
      return new Response(JSON.stringify({ data: msgs.map(() => ({ status: "ok", id: "t" })) }));
    }) as typeof fetch;
    await sendPushes(env, now, fetcher);
    await sendPushes(env, new Date(now.getTime() + 60_000), fetcher);
    expect([...sent].sort()).toEqual([...tokens].sort());
  });
});
