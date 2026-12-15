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
const call = (env: Env, method: string, token: string, change: number) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(method === "POST" ? { token, profile } : { token }),
    headers: { "content-type": "application/json", "x-change": String(change) } }), env);

describe("removal rows and late requests", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());
  const setup = () => {
    const { db, raw } = makeD1();
    return { env: { DB: db } as Env, held: () => raw.prepare("SELECT token FROM devices").all().map((r) => r.token), raw };
  };

  // Found when requests were ordered by the phone's clock: a phone whose clock was ahead when it turned alerts off,
  // and was corrected since, could never turn them on. They are counted now (Codex alerts r2 F1), and a phone that
  // is behind the count is told where to go on from.
  it("a phone whose numbers fell behind (a reinstall) is told the last one and can turn alerts on again", async () => {
    const { env, held } = setup();
    expect((await call(env, "DELETE", A, 86_400_000)).status).toBe(200);
    const res = await call(env, "POST", A, 1);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "late", after: 86_400_000, registered: false });
    expect((await call(env, "POST", A, 86_400_001)).status).toBe(200);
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
