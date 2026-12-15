import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "../src/devices";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import { rowToEvent } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass 3 on alerts (push-alerts f70c665): spec 5 and 10 (removal rows and the README that describes
// them), a removal that arrives late, and spec 9 (the price alert's title next to its body).
const NOW = new Date("2026-12-14T12:00:00.000Z");
const A = "ExponentPushToken[aaaaaaaaaaaa]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const call = (env: Env, method: string, token: string, sentAt: number) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(method === "POST" ? { token, profile } : { token }),
    headers: { "content-type": "application/json", "x-sent-at": String(sentAt) } }), env);

describe("removal rows and late requests", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());
  const setup = () => {
    const { db, raw } = makeD1();
    return { env: { DB: db } as Env, held: () => raw.prepare("SELECT token FROM devices").all().map((r) => r.token), raw };
  };

  // backend/README.md says a registration made before the last removal is refused "for 10 minutes". The refusal
  // has no end: register() reads the row whatever its age, and only the next removal (of any phone) deletes it.
  // A phone whose clock was ahead when it turned alerts off, and was corrected since, can then never turn them on.
  it("a removal refuses an older registration only for ten minutes (backend/README.md), so a phone with its clock set back can turn alerts on again", async () => {
    const { env, held } = setup();
    const aheadOneDay = NOW.getTime() + 86_400_000; // the phone's clock was a day fast when it turned alerts off
    expect((await call(env, "DELETE", A, aheadOneDay)).status).toBe(200);
    vi.setSystemTime(NOW.getTime() + 60 * 60_000); // an hour later, clock corrected, the person turns alerts on again
    const res = await call(env, "POST", A, NOW.getTime() + 60 * 60_000);
    expect(res.status).toBe(200);
    expect(held()).toEqual([A]);
  });
});

describe("a price alert's title and the brief's own sentence say the same size", () => {
  // The brief (GET /brief, and the event page the alert opens) says "JUP fell 12.4% in 24 hours."; the alert's
  // title is built with toFixed(1) instead of the ranker's rounding and says 12.3% for the same event.
  it("a 24 h move of -12.35% is the same size in the push title and in the brief's reason", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,NULL,NULL,?)")
      .run("pm_jup", "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: -12.35 }), NOW.toISOString());
    await register(env, { token: A, profile }, NOW);
    const sent: { title: string }[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const msgs = JSON.parse(init.body as string) as { title: string }[];
      sent.push(...msgs);
      return new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
    }) as unknown as typeof fetch;
    expect(await sendPushes(env, NOW, f)).toBe(1);
    const event = rowToEvent(raw.prepare("SELECT * FROM events WHERE id = 'pm_jup'").get() as Record<string, unknown>);
    const brief = rank({ ...profile, pushedEventIds: [] }, [event], NOW, { reasonsFor: "all" });
    const size = (s: string) => /(\d+(?:\.\d+)?)%/.exec(s)?.[1];
    expect(size(sent[0]!.title)).toBe(size(brief.reasons["pm_jup"]!.join(" ")));
  });
});
