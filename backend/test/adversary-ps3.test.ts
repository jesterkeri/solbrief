import { describe, expect, it } from "vitest";
import { parseRegistration, register } from "../src/devices";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";

describe("adversary ps3: SQL candidate filter vs the ranker's matching", () => {
  it("an opportunity whose skill matches only by Unicode case folding is pushed, as rank() over all events would", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const opp: Event = {
      id: "op_unicode", type: "opportunity", observedAt: NOW.toISOString(), subject: { listingSlug: "s1" },
      evidence: { source: "superteam", title: "Build a thing" },
      deadline: new Date(NOW.getTime() + 6 * 3_600_000).toISOString(), requirements: { skills: ["ÉCOLE"] },
    };
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(opp.id, opp.type, opp.observedAt, JSON.stringify(opp.subject), JSON.stringify(opp.evidence), opp.deadline!, JSON.stringify(opp.requirements), opp.observedAt);
    const reg = parseRegistration({ token: TOKEN, profile: { skills: ["école"] } });
    expect(reg).not.toBeNull();
    await register(env, reg!, NOW);
    // Ground truth: the ranker over all events pushes it.
    expect(rank({ ...reg!.profile, pushedEventIds: [] }, [opp], NOW).push?.id).toBe("op_unicode");
    const calls: { data: { eventId: string } }[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string);
      calls.push(...msgs);
      return new Response(JSON.stringify({ data: msgs.map((_: unknown, i: number) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    await sendPushes(env, NOW, f);
    expect(calls.map((c) => c.data.eventId)).toEqual(["op_unicode"]);
  });
});
