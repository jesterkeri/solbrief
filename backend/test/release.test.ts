import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import worker from "../src/index";
import { sendPushes, WINDOW_MS } from "../src/push";
import { parseRelease, RELEASE_BODY, sendReleasePushes } from "../src/release";
import { runGroup } from "../src/ticker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

// The new-version alert (src/release.ts): a release row is announced once to every phone that signed up before it,
// under the event alerts' delivery rules, and GET /events?id= serves it as a card the 15 Dec app can draw.
const NOW = new Date("2026-12-22T12:05:00.000Z");
const BEFORE = new Date("2026-12-15T19:00:30.441Z");
const PUBLISHED = "2026-12-22T10:00:00.000Z";
const UNTIL = "2026-12-29T10:00:00.000Z";
const URL_ = "https://github.com/jesterkeri/solbrief/releases/tag/v1.0.2";
const A = "ExponentPushToken[phoneaaaaaaaaa1]";
const B = "ExponentPushToken[phonebbbbbbbbb2]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

function setup() {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const addRelease = (o: Partial<Record<"id" | "version" | "url" | "published_at" | "until", string>> = {}) =>
    raw.prepare("INSERT INTO releases (id, version, url, published_at, until) VALUES (?,?,?,?,?)")
      .run(o.id ?? "rel_1-0-2", o.version ?? "1.0.2", o.url ?? URL_, o.published_at ?? PUBLISHED, o.until ?? UNTIL);
  const addEvent = (e: Event) =>
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), null, null, e.observedAt);
  return { env, raw, addRelease, addEvent };
}
type Msg = { to: string; title: string; body: string; channelId: string; data: { eventId: string; pushId: string } };
function expo(reply: (msgs: Msg[]) => Response) {
  const calls: Msg[][] = [];
  const f = (async (_url: string, init: RequestInit) => {
    const msgs = JSON.parse(init.body as string) as Msg[];
    calls.push(msgs);
    return reply(msgs);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));
const get = (env: Env, path: string) => worker.fetch(new Request(`https://x${path}`), env);

describe("release alert", () => {
  it("tells every phone that signed up before the release, once, with the card's id", async () => {
    const { env, raw, addRelease } = setup();
    await register(env, { token: A, profile }, BEFORE);
    await register(env, { token: B, profile: { ...profile, followedTokens: [] } }, BEFORE);
    addRelease();
    const x = expo(ok);
    expect(await sendReleasePushes(env, NOW, x.f)).toBe(2);
    expect(x.calls).toHaveLength(1);
    const msgs = x.calls[0]!;
    expect(msgs.map((m) => m.to).sort()).toEqual([A, B]);
    for (const m of msgs) {
      expect(m.title).toBe("Sol Brief 1.0.2 is out");
      expect(m.body).toBe(RELEASE_BODY);
      expect(m.channelId).toBe("brief");
      expect(m.data.eventId).toBe("rel_1-0-2");
      expect(m.data.pushId).toMatch(/^[0-9a-f-]{36}$/);
    }
    expect(raw.prepare("SELECT status FROM pushes ORDER BY token").all()).toEqual([{ status: "sent" }, { status: "sent" }]);
    // Never again, in a later window either.
    expect(await sendReleasePushes(env, new Date(NOW.getTime() + 2 * WINDOW_MS), x.f)).toBe(0);
    expect(x.calls).toHaveLength(1);
  });

  it("a phone that signed up after the release, or none at all, is not told", async () => {
    const { env, addRelease } = setup();
    await register(env, { token: A, profile }, new Date("2026-12-22T11:00:00.000Z"));
    addRelease();
    const x = expo(ok);
    expect(await sendReleasePushes(env, NOW, x.f)).toBe(0);
    expect(x.calls).toHaveLength(0);
  });

  it("nothing before published_at, nothing from until on, and the newest active release only", async () => {
    const { env, addRelease } = setup();
    await register(env, { token: A, profile }, BEFORE);
    addRelease({ id: "rel_1-0-1", version: "1.0.1", published_at: "2026-12-20T10:00:00.000Z" });
    addRelease();
    addRelease({ id: "rel_1-0-3", version: "1.0.3", published_at: "2026-12-23T10:00:00.000Z" });
    const x = expo(ok);
    expect(await sendReleasePushes(env, NOW, x.f)).toBe(1);
    expect(x.calls[0]![0]!.data.eventId).toBe("rel_1-0-2");
    const late = setup();
    await register(late.env, { token: A, profile }, BEFORE);
    late.addRelease({ until: "2026-12-22T12:00:00.000Z" });
    expect(await sendReleasePushes(late.env, NOW, x.f)).toBe(0);
    expect(x.calls).toHaveLength(1);
  });

  it("a malformed release is never sent or served", async () => {
    for (const bad of [
      { url: "http://github.com/x" },
      { url: "javascript:alert(1)" },
      { published_at: "2026-12-22T10:00:00Z" },
      { until: PUBLISHED },
      { version: "1.0.2 <b>" },
      { id: "rel_1.0.2" },
    ]) {
      const { env, addRelease } = setup();
      await register(env, { token: A, profile }, BEFORE);
      addRelease(bad);
      const x = expo(ok);
      expect(await sendReleasePushes(env, NOW, x.f)).toBe(0);
      expect(x.calls).toHaveLength(0);
      const id = bad.id ?? "rel_1-0-2";
      expect((await get(env, `/events?id=${encodeURIComponent(id)}`)).status).not.toBe(200);
    }
    expect(parseRelease({ id: "rel_1-0-2", version: "1.0.2", url: URL_, published_at: PUBLISHED, until: UNTIL })).not.toBeNull();
  });

  it("takes the phone's 30-minute slot: no event alert after it, and none before it in the window", async () => {
    const { env, addRelease, addEvent } = setup();
    await register(env, { token: A, profile }, BEFORE);
    addEvent({ id: "pm_jup", type: "price_move", observedAt: NOW.toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } });
    addRelease();
    const x = expo(ok);
    expect(await sendReleasePushes(env, NOW, x.f)).toBe(1);
    expect(await sendPushes(env, new Date(NOW.getTime() + 60_000), x.f)).toBe(0);
    expect(await sendPushes(env, new Date(NOW.getTime() + WINDOW_MS + 1), x.f)).toBe(1);
    expect(x.calls.map((c) => c[0]!.data.eventId)).toEqual(["rel_1-0-2", "pm_jup"]);
    // The other way round: an event alert in the window holds the release back until the window ends.
    const s = setup();
    await register(s.env, { token: A, profile }, BEFORE);
    s.addEvent({ id: "pm_jup", type: "price_move", observedAt: NOW.toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } });
    s.addRelease();
    const y = expo(ok);
    expect(await sendPushes(s.env, NOW, y.f)).toBe(1);
    expect(await sendReleasePushes(s.env, new Date(NOW.getTime() + 60_000), y.f)).toBe(0);
    expect(await sendReleasePushes(s.env, new Date(NOW.getTime() + WINDOW_MS + 1), y.f)).toBe(1);
  });

  it("a failed send is recorded, never retried, and the run is an error; a gone phone is unregistered", async () => {
    const { env, raw, addRelease } = setup();
    await register(env, { token: A, profile }, BEFORE);
    addRelease();
    const down = expo(() => new Response("bad gateway", { status: 502 }));
    await expect(sendReleasePushes(env, NOW, down.f)).rejects.toThrow(/upstream status/);
    expect(raw.prepare("SELECT status FROM pushes").all()).toEqual([{ status: "failed" }]);
    expect(await sendReleasePushes(env, new Date(NOW.getTime() + 2 * WINDOW_MS), expo(ok).f)).toBe(0);

    const g = setup();
    await register(g.env, { token: B, profile }, BEFORE);
    g.addRelease();
    const gone = expo((msgs) => new Response(JSON.stringify({ data: msgs.map(() => ({ status: "error", details: { error: "DeviceNotRegistered" } })) })));
    expect(await sendReleasePushes(g.env, NOW, gone.f)).toBe(0);
    expect(g.raw.prepare("SELECT COUNT(*) n FROM devices").get()).toEqual({ n: 0 });
  });

  it("a release that fails does not stop the event alerts of the same run, and is its own run", async () => {
    const { env, raw, addEvent } = setup();
    await register(env, { token: A, profile }, BEFORE);
    addEvent({ id: "pm_jup", type: "price_move", observedAt: new Date().toISOString(), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 40 } });
    raw.exec("DROP TABLE releases");
    const real = globalThis.fetch;
    const x = expo(ok);
    globalThis.fetch = x.f;
    try { await runGroup(env, "push"); } finally { globalThis.fetch = real; }
    const runs = raw.prepare("SELECT collector, ok FROM collector_runs ORDER BY collector").all();
    expect(runs).toEqual([{ collector: "push", ok: 1 }, { collector: "release", ok: 0 }]);
    expect(x.calls.map((c) => c[0]!.data.eventId)).toEqual(["pm_jup"]);
  });
});

describe("release card", () => {
  it("GET /events?id= serves the release as a card both apps draw, and never in a list or brief", async () => {
    const { env, addRelease } = setup();
    addRelease();
    const res = await get(env, "/events?id=rel_1-0-2");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { event: Record<string, unknown>; now: string };
    expect(body.event).toEqual({
      id: "rel_1-0-2", type: "sdk_major", observedAt: PUBLISHED, subject: { pkg: "Sol Brief" },
      evidence: { source: "web", title: "Sol Brief 1.0.2", url: URL_ },
    });
    expect((await get(env, "/events?id=rel_9-9-9")).status).toBe(404);
    const list = (await (await get(env, "/events?limit=50")).json()) as { events: { id: string }[] };
    expect(list.events.map((e) => e.id)).not.toContain("rel_1-0-2");
    const brief = (await (await get(env, "/brief?token=JUP&token=SOL")).json()) as { items: { event: { id: string } }[] };
    expect(brief.items.map((i) => i.event.id)).not.toContain("rel_1-0-2");
  });
});
