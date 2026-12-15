import { expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const start = new Date("2026-12-13T12:05:00Z");
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const ev = (id: string, at: Date, pct: number): Event => ({ id, type: "price_move", observedAt: at.toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: pct } });

// The run's clock moves 10 minutes between the run start and the claim (slow D1). The ranker is judged at the
// claim time, where an event stamped 8 minutes after the start is already "known" (within the 5 minute skew).
// The loader only reads events up to start + 6 minutes, so the best event is never ranked and a weaker one
// uses the phone's one push for the window.
it("an event already stored and known at the claim time is ranked, not skipped by the load horizon", async () => {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile }, new Date("2026-12-13T11:00:00Z"));
  const weak = ev("weak", new Date(start.getTime() - 3_600_000), 9);
  const best = ev("best", new Date(start.getTime() + 8 * 60_000), 20);
  for (const e of [weak, best]) raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), null, null, e.observedAt);
  const later = new Date(start.getTime() + 10 * 60_000);
  expect(rank({ ...profile, pushedEventIds: [] }, [weak, best], later).push?.id).toBe("best");
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const m = JSON.parse(init.body as string) as { data: { eventId: string } }[];
    sent.push(...m.map((x) => x.data.eventId));
    return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) }));
  }) as typeof fetch;
  let reads = 0;
  await sendPushes(env, () => (reads++ === 0 ? start : later), f);
  expect(sent).toEqual(["best"]);
});

// Added with the fix: a claim reading later than start + MAX_RUN_MS sends nothing (the load may not cover
// what is known then), and the phone is served at a later run.
it("a claim reading more than MAX_RUN_MS after the start sends nothing; a later run sends the ranker's pick", async () => {
  const { MAX_RUN_MS } = await import("../src/push");
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile }, new Date("2026-12-13T11:00:00Z"));
  const weak = ev("weak", new Date(start.getTime() - 3_600_000), 9);
  const best = ev("best", new Date(start.getTime() + MAX_RUN_MS + 4 * 60_000), 20);
  for (const e of [weak, best]) raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), null, null, e.observedAt);
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => {
    const m = JSON.parse(init.body as string) as { data: { eventId: string } }[];
    sent.push(...m.map((x) => x.data.eventId));
    return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) }));
  }) as typeof fetch;
  const late = new Date(start.getTime() + MAX_RUN_MS + 1000);
  let reads = 0;
  await sendPushes(env, () => (reads++ === 0 ? start : late), f);
  expect(sent).toEqual([]);
  const next = new Date(late.getTime() + 60_000);
  await sendPushes(env, () => next, f);
  expect(sent).toEqual(["best"]);
});
