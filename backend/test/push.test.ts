import { describe, expect, it } from "vitest";
import { MAX_DEVICES, parseRegistration, register, type Profile } from "../src/devices";
import worker from "../src/index";
import { EXPO_PUSH_URL, sendPushes, WINDOW_MS } from "../src/push";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const TOKEN = "ExponentPushToken[abcdefghij1234]";
const profile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };

function setup() {
  const { db, raw } = makeD1();
  const env = { DB: db } as Env;
  const addEvent = (e: Event) =>
    raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
  return { env, raw, addEvent };
}

const move = (id: string, token: string, pct: number, at = NOW): Event =>
  ({ id, type: "price_move", observedAt: at.toISOString(), subject: { token }, evidence: { source: "coingecko", pctMove: pct } });

function expo(reply: (msgs: { to: string; data: { eventId: string; pushId: string } }[]) => Response) {
  const calls: { url: string; msgs: { to: string; title: string; body: string; channelId: string; data: { eventId: string; pushId: string } }[] }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const msgs = JSON.parse(init.body as string);
    calls.push({ url, msgs });
    return reply(msgs);
  }) as unknown as typeof fetch;
  return { f, calls };
}
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));

describe("device registration", () => {
  it("accepts a bounded profile and rejects anything else", () => {
    expect(parseRegistration({ token: TOKEN, profile })).toEqual({ token: TOKEN, profile: { ...profile } });
    expect(parseRegistration({ token: "not a token", profile })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile, extra: 1 })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile: { ...profile, pushedEventIds: [] } })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile: { ...profile, holdings: { BONK: -1 } } })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile: { ...profile, declaredPackages: { leftpad: 1 } } })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile: { ...profile, skills: ["x".repeat(51)] } })).toBeNull();
    expect(parseRegistration({ token: TOKEN, profile: { ...profile, region: " Nigeria" } })).toBeNull();
  });
  it("caps new phones at MAX_DEVICES but always updates a known one", async () => {
    const { env, raw } = setup();
    const ins = raw.prepare("INSERT INTO devices (token, profile, registered_at, updated_at) VALUES (?, '{}', 'x', 'x')");
    for (let i = 0; i < MAX_DEVICES; i++) ins.run(`ExponentPushToken[device${String(i).padStart(6, "0")}]`);
    expect(await register(env, { token: TOKEN, profile }, NOW)).toBe("full");
    expect(await register(env, { token: "ExponentPushToken[device000007]", profile }, NOW)).toBe("registered");
  });
  it("routes: POST registers, DELETE removes, other methods and bad bodies are refused", async () => {
    const { env, raw } = setup();
    const call = (method: string, body?: string, type = "application/json") =>
      worker.fetch(new Request("https://x/devices", { method, ...(body !== undefined ? { body, headers: { "content-type": type } } : {}) }), env);
    expect((await call("GET")).status).toBe(405);
    expect((await call("POST", JSON.stringify({ token: TOKEN, profile }), "text/plain")).status).toBe(400);
    expect((await call("POST", "x".repeat(9000))).status).toBe(400);
    expect((await call("POST", JSON.stringify({ token: TOKEN, profile }))).status).toBe(200);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 1 });
    expect((await call("DELETE", JSON.stringify({ token: TOKEN }))).status).toBe(200);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 0 });
  });
});

describe("push sender", () => {
  it("sends the ranker's one push with eventId and pushId, once per phone and event", async () => {
    const { env, raw, addEvent } = setup();
    await register(env, { token: TOKEN, profile }, NOW);
    addEvent(move("pm_jup", "JUP", 40));
    const x = expo(ok);
    expect(await sendPushes(env, NOW, x.f)).toBe(1);
    expect(x.calls).toHaveLength(1);
    expect(x.calls[0]!.url).toBe(EXPO_PUSH_URL);
    const m = x.calls[0]!.msgs[0]!;
    expect(m.to).toBe(TOKEN);
    expect(m.data.eventId).toBe("pm_jup");
    expect(m.data.pushId).toMatch(/^[0-9a-f-]{36}$/);
    expect(m.channelId).toBe("brief");
    expect(m.body.length).toBeGreaterThan(0);
    expect(raw.prepare("SELECT status, ticket, push_id FROM pushes").all()).toEqual([{ status: "sent", ticket: "t0", push_id: m.data.pushId }]);
    // Next window: the same event is not pushed again.
    expect(await sendPushes(env, new Date(NOW.getTime() + WINDOW_MS), x.f)).toBe(0);
    expect(x.calls).toHaveLength(1);
  });
  it("sends at most one push per phone per window, the next one in the next window", async () => {
    const { env, addEvent } = setup();
    await register(env, { token: TOKEN, profile: { ...profile, followedTokens: ["JUP", "BONK"] } }, NOW);
    addEvent(move("pm_jup", "JUP", 40));
    addEvent(move("pm_bonk", "BONK", 30));
    const x = expo(ok);
    expect(await sendPushes(env, NOW, x.f)).toBe(1);
    expect(await sendPushes(env, new Date(NOW.getTime() + 60_000), x.f)).toBe(0);
    expect(await sendPushes(env, new Date(NOW.getTime() + WINDOW_MS), x.f)).toBe(1);
    expect(x.calls.map((c) => c.msgs[0]!.data.eventId).sort()).toEqual(["pm_bonk", "pm_jup"]);
  });
  it("a failed send is recorded and never retried", async () => {
    const { env, raw, addEvent } = setup();
    await register(env, { token: TOKEN, profile }, NOW);
    addEvent(move("pm_jup", "JUP", 40));
    const down = expo(() => new Response("bad gateway", { status: 502 }));
    // Changed after adversary ps5: Expo down makes an error run; the claim is still recorded as failed.
    await expect(sendPushes(env, NOW, down.f)).rejects.toThrow("upstream");
    expect(raw.prepare("SELECT status, ticket FROM pushes").all()).toEqual([{ status: "failed", ticket: "request failed" }]);
    const up = expo(ok);
    expect(await sendPushes(env, new Date(NOW.getTime() + WINDOW_MS), up.f)).toBe(0);
    expect(up.calls).toHaveLength(0);
  });
  it("a phone Expo no longer knows is unregistered", async () => {
    const { env, raw, addEvent } = setup();
    await register(env, { token: TOKEN, profile }, NOW);
    addEvent(move("pm_jup", "JUP", 40));
    const gone = expo((msgs) => new Response(JSON.stringify({ data: msgs.map(() => ({ status: "error", message: "x", details: { error: "DeviceNotRegistered" } })) })));
    expect(await sendPushes(env, NOW, gone.f)).toBe(0);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 0 });
    expect(raw.prepare("SELECT status, ticket FROM pushes").all()).toEqual([{ status: "failed", ticket: "DeviceNotRegistered" }]);
  });
  it("nothing material: nothing is sent and nothing is recorded", async () => {
    const { env, raw, addEvent } = setup();
    await register(env, { token: TOKEN, profile }, NOW);
    addEvent(move("pm_jup", "JUP", 1));
    const x = expo(ok);
    expect(await sendPushes(env, NOW, x.f)).toBe(0);
    expect(x.calls).toHaveLength(0);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM pushes").get()).toEqual({ n: 0 });
  });
});

describe("push candidates", () => {
  it("ranking only the events that could push picks the same push as ranking all of them", async () => {
    const { rank } = await import("../src/ranker");
    const { couldPush } = await import("../src/push");
    const now = new Date("2026-12-13T12:00:00Z");
    const tokens = ["JUP", "jup ", "BONK", "WIF"];
    const skills = ["Video", "design", "Rust"];
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let pushes = 0;
    for (let round = 0; round < 300; round++) {
      const ev: Event[] = [];
      for (let i = 0; i < 12; i++) {
        const k = rnd(4), at = new Date(now.getTime() - rnd(60) * 3_600_000).toISOString();
        if (k === 0) ev.push({ id: `pm${i}`, type: "price_move", observedAt: at, subject: { token: tokens[rnd(4)]! }, evidence: { source: "coingecko", pctMove: rnd(100) - 50 } });
        else if (k === 1) ev.push({ id: `lq${i}`, type: "liquidity_withdrawal", observedAt: at, subject: { token: tokens[rnd(4)]!, pool: `pool${rnd(3)}` }, evidence: { source: "coingecko", amountUsd: rnd(2_000_000) } });
        else if (k === 2) ev.push({ id: `op${i}`, type: "opportunity", observedAt: at, subject: { listingSlug: `s${i}` }, evidence: { source: rnd(4) === 0 ? "web" : "superteam", title: `T${i}` }, deadline: new Date(now.getTime() + (1 + rnd(48)) * 3_600_000).toISOString(), requirements: { skills: [skills[rnd(3)]!], region: rnd(2) ? ["Global"] : [] } });
        else ev.push({ id: `sdk${i}`, type: "sdk_major", observedAt: at, subject: { pkg: rnd(2) ? "@solana/kit" : "@coral-xyz/anchor" }, evidence: { source: "npm", major: 2 + rnd(3) } });
      }
      const profile: Profile = { followedTokens: rnd(4) ? ["JUP"] : [], followedPools: rnd(2) ? ["pool1"] : [], holdings: rnd(2) ? { BONK: 5000 } : {}, skills: rnd(4) ? ["video", "RUST"] : [], declaredPackages: rnd(2) ? { "@solana/kit": 2 } : {} };
      const user = { ...profile, pushedEventIds: rnd(3) === 0 ? [ev[rnd(12)]!.id] : [] };
      const full = rank(user, ev, now).push?.id;
      if (full) pushes++;
      expect(rank(user, ev.filter((e) => couldPush(profile, e)), now).push?.id).toBe(full);
    }
    expect(pushes).toBeGreaterThan(50); // not vacuous
  });
});

describe("push rotation", () => {
  // Renamed after adversary ps6: ordering is tested by adversary-ps4.
  it("a run ranks at most PHONES_PER_RUN phones, and the next run reaches the rest", async () => {
    const { PHONES_PER_RUN } = await import("../src/devices");
    const { env, addEvent } = setup();
    const n = PHONES_PER_RUN + 5;
    for (let i = 0; i < n; i++) await register(env, { token: `ExponentPushToken[phone${String(i).padStart(6, "0")}]`, profile }, NOW);
    addEvent(move("pm_jup", "JUP", 40));
    const x = expo(ok);
    expect(await sendPushes(env, NOW, x.f)).toBe(PHONES_PER_RUN);
    expect(await sendPushes(env, new Date(NOW.getTime() + 60_000), x.f)).toBe(5);
    const all = x.calls.flatMap((c) => c.msgs.map((m) => m.to));
    expect(new Set(all).size).toBe(n);
  });
});

describe("push through SQL", () => {
  it("over random stored events, the push sent is the one rank() picks over all of them", async () => {
    const { rank } = await import("../src/ranker");
    const tokens = ["JUP", "jup ", "BONK", "\u00a0Jup", "WIF"], skills = ["Video", " design", "Rust", "\u00c9COLE"];
    let seed = 11;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let pushes = 0;
    for (let round = 0; round < 120; round++) {
      const { env, raw, addEvent } = setup();
      const ev: Event[] = [];
      for (let i = 0; i < 15; i++) {
        const k = rnd(4), at = new Date(NOW.getTime() - (rnd(220) - 2) * 3_600_000).toISOString();
        const e: Event = k === 0 ? { id: `pm${i}`, type: "price_move", observedAt: at, subject: { token: tokens[rnd(5)]! }, evidence: { source: "coingecko", pctMove: rnd(100) - 50 } }
          : k === 1 ? { id: `lq${i}`, type: "liquidity_withdrawal", observedAt: at, subject: { token: tokens[rnd(5)]!, pool: `Pool${rnd(3)}AAAAAAAAAAAAAAAAAAAA` }, evidence: { source: "coingecko", amountUsd: rnd(2_000_000) } }
          : k === 2 ? { id: `op${i}`, type: "opportunity", observedAt: at, subject: { listingSlug: `s${i}` }, evidence: { source: rnd(4) === 0 ? "web" : "superteam", title: `T${i}` }, ...(rnd(5) ? { deadline: new Date(NOW.getTime() + (rnd(60) - 6) * 3_600_000).toISOString() } : {}), requirements: { skills: [skills[rnd(4)]!], region: rnd(2) ? ["Global"] : [] } }
          : { id: `sdk${i}`, type: "sdk_major", observedAt: at, subject: { pkg: rnd(2) ? "@solana/kit" : "@coral-xyz/anchor" }, evidence: { source: "npm", major: 2 + rnd(3) } };
        ev.push(e);
        addEvent(e);
      }
      const p: Profile = { followedTokens: rnd(4) ? ["JUP"] : [], followedPools: rnd(2) ? ["Pool1AAAAAAAAAAAAAAAAAAAA"] : [], holdings: rnd(2) ? { BONK: 5000 } : {}, skills: rnd(4) ? ["video", "Design", "\u00e9cole"] : [], declaredPackages: rnd(2) ? { "@solana/kit": 2 } : {} };
      // Through the real parser, as POST /devices would store it.
      const reg = parseRegistration({ token: TOKEN, profile: p });
      expect(reg).not.toBeNull();
      await register(env, reg!, NOW);
      const want = rank({ ...p, pushedEventIds: [] }, ev, NOW).push?.id;
      const x = expo(ok);
      await sendPushes(env, NOW, x.f);
      const got = x.calls[0]?.msgs[0]?.data.eventId;
      expect(got).toBe(want);
      if (want) pushes++;
      raw.close();
    }
    expect(pushes).toBeGreaterThan(40); // not vacuous
  });
});

describe("token spelling", () => {
  it("ExpoPushToken[x] and ExponentPushToken[x] are one phone", async () => {
    const { env, raw } = setup();
    const a = parseRegistration({ token: "ExpoPushToken[abcdefghij1234]", profile })!;
    expect(a.token).toBe(TOKEN);
    await register(env, a, NOW);
    await register(env, parseRegistration({ token: TOKEN, profile })!, NOW);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM devices").get()).toEqual({ n: 1 });
  });
});
