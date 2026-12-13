import { expect, it, vi } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import * as R from "../src/ranker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary ps25. Superteam hackathons and projects can have no deadline, and stored events are never
// deleted, so open-ended listings pile up. One with no deadline that is a day old or more has fresh = 0, so
// its score is at most OPP_MATCH_POINTS + FIT_MAX_POINTS + NO_DEADLINE_POINTS = 62, below OPP_PUSH_BAR (63):
// the ranker can never push it. The sender still loads every such listing matching a phone's skills (the
// SQL has no age bound on a deadline-less opportunity) and ranks all of them for every phone, plus
// pushCheckTimes over them. The Workers Free limit is 10 ms CPU per invocation.
const NOW = new Date("2026-12-13T12:05:00Z");
const HOUR = 3_600_000;

it("events that can never reach the push bar are not loaded and ranked for every phone", async () => {
  expect(R.OPP_MATCH_POINTS + R.FIT_MAX_POINTS + R.NO_DEADLINE_POINTS).toBeLessThan(R.OPP_PUSH_BAR); // the premise, from the ranker's own constants
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const ins = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`);
  ins.run("pm1", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 20 }), null, null, "x");
  const STALE = 300;
  for (let i = 0; i < STALE; i++)
    ins.run(`op${i}`, "opportunity", new Date(NOW.getTime() - (30 + i) * HOUR).toISOString(), JSON.stringify({ listingSlug: "s" + i }),
      JSON.stringify({ source: "superteam", title: "T" + i }), null, JSON.stringify({ skills: ["rust", "design", "video"], region: ["global"] }), "x");
  const skills = ["rust", "design", "video"];
  for (let i = 0; i < 25; i++)
    await register(env, { token: `ExponentPushToken[phone${String(i).padStart(6, "0")}]`, profile: { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills, declaredPackages: {} } }, NOW);
  let handed = 0, staleHanded = 0;
  const real = R.rank;
  vi.spyOn(R, "rank").mockImplementation((u, ev, ...a) => { handed += ev.length; staleHanded += ev.filter((e) => e.id.startsWith("op")).length; return real(u, ev, ...a); });
  let t = NOW.getTime();
  const f = (async (_u: string, init: RequestInit) => new Response(JSON.stringify({ data: JSON.parse(init.body as string).map(() => ({ status: "ok", id: "x" })) }))) as unknown as typeof fetch;
  expect(await sendPushes(env, () => new Date((t += 2)), f)).toBe(25); // not vacuous: the JUP move is pushed to all 25
  vi.restoreAllMocks();
  expect(staleHanded, `rank() was handed ${staleHanded} listings that can never push (${handed} events in all)`).toBe(0);
}, 60000);

// Control added with the fix: a listing with no deadline, still fresh, is loaded and pushed.
it("a fresh listing with no deadline still pushes", async () => {
  const { makeD1 } = await import("./support/d1");
  const { register } = await import("../src/devices");
  const { sendPushes } = await import("../src/push");
  const H = 3_600_000, T = Date.parse("2026-12-13T12:05:00.000Z");
  const { db, raw } = makeD1(); const env = { DB: db } as any;
  await register(env, { token: "ExponentPushToken[abcdefghij1234]", profile: { followedTokens: [], followedPools: [], holdings: {}, skills: ["rust", "design", "video"], declaredPackages: {} } } as never, new Date(T - H));
  const at = new Date(T - 2 * H).toISOString();
  raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run("fresh_open", "opportunity", at, JSON.stringify({ listingSlug: "fresh-open" }), JSON.stringify({ source: "superteam", title: "Open" }), null, JSON.stringify({ skills: ["rust", "design", "video"], region: ["Global"] }), at);
  const sent: string[] = [];
  const f = (async (_u: string, init: RequestInit) => { const m = JSON.parse(init.body as string); sent.push(...m.map((x: any) => x.data.eventId)); return new Response(JSON.stringify({ data: m.map(() => ({ status: "ok", id: "t" })) })); }) as typeof fetch;
  await sendPushes(env, () => new Date(T), f);
  expect(sent).toEqual(["fresh_open"]);
});
