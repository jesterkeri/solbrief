import { describe, expect, it } from "vitest";
import { parseRegistration, register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const A = "ExponentPushToken[aaaaaaaaaa1111]";
const B = "ExponentPushToken[bbbbbbbbbb2222]";

function setup() {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const addEvent = (e: Event) =>
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
  return { env, raw, addEvent };
}
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));

describe("adversary ps6: one phone's hostile skill must not stop another phone's push", () => {
  for (const skill of ["\ud800", "\udfff", "a\ud800b", "\u{1F600}"]) {
    it(`a registered skill ${JSON.stringify(skill)} does not stop other phones`, async () => {
      const { env, addEvent } = setup();
      const hostile = parseRegistration({ token: A, profile: { skills: [skill] } });
      expect(hostile).not.toBeNull();
      await register(env, hostile!, new Date(NOW.getTime() - 120_000));
      await register(env, parseRegistration({ token: B, profile: { followedTokens: ["JUP"] } })!, NOW);
      addEvent({ id: "pm_jup", type: "price_move", observedAt: NOW.toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } });
      const sent: string[] = [];
      const f = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sent.push(...m.map((x: { to: string }) => x.to)); return ok(m); }) as unknown as typeof fetch;
      await sendPushes(env, NOW, f);
      expect(sent).toEqual([B]);
    });
  }
});
