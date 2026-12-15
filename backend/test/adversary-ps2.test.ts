import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import { rowToEvent } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const profile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["Video", "Design"], declaredPackages: {} };

describe("adversary ps2: push sender", () => {
  it("an old but still open opportunity is pushed even when 1000 newer unrelated events exist (the push is the one rank() picks over all events)", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    await register(env, { token: TOKEN, profile }, NOW);
    const ins = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`);
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    for (let i = 0; i < 1000; i++) {
      ins.run(`pm_${i}`, "price_move", at(60_000 + i), JSON.stringify({ token: "ZZZ" }), JSON.stringify({ source: "coingecko", pctMove: 40 }), null, null, at(60_000));
    }
    ins.run("op_old", "opportunity", at(3 * 24 * 3_600_000), JSON.stringify({ listingSlug: "s" }), JSON.stringify({ source: "superteam", title: "T" }),
      new Date(NOW.getTime() + 20 * 3_600_000).toISOString(), JSON.stringify({ skills: ["Video", "Design"], region: ["Global"] }), at(3 * 24 * 3_600_000));
    // Control: the ranker over every stored event picks the opportunity.
    const all = raw.prepare("SELECT * FROM events").all().map((r) => rowToEvent(r as Record<string, unknown>));
    expect(rank({ ...profile, pushedEventIds: [] }, all, NOW).push?.id).toBe("op_old");
    const sent: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string);
      for (const m of msgs) sent.push(m.data.eventId);
      return new Response(JSON.stringify({ data: msgs.map((_: unknown, i: number) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    await sendPushes(env, NOW, f);
    expect(sent).toEqual(["op_old"]);
  });
});
