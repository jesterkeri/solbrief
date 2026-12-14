import { describe, expect, it } from "vitest";
import { buildBrief, loadBriefEvents, MAX_ITEMS, parseBriefQuery, REPLAY_EVENTS, REPLAY_NOW } from "../src/brief";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const q = (s: string) => parseBriefQuery(new URLSearchParams(s));

describe("GET /brief query", () => {
  it("reads a profile", () => {
    const r = q("token=JUP&token=BONK&hold=BONK:500&skill=Video&skill=Writing&region=Nigeria&pkg=@solana/kit:2");
    expect(r?.profile).toMatchObject({ followedTokens: ["JUP", "BONK"], holdings: { BONK: 500 }, skills: ["Video", "Writing"], region: "Nigeria", declaredPackages: { "@solana/kit": 2 } });
    expect(r?.replay).toBe(false);
    expect(q("")?.profile.followedTokens).toEqual([]);
  });
  it("refuses unknown keys and values out of bounds", () => {
    for (const s of ["x=1", "token=J U P", "token=" + "A".repeat(21), "skill=" + "a".repeat(51), "skill=%20Video", "hold=BONK", "hold=BONK:-1",
      "pkg=left-pad:1", "pkg=@solana/kit:x", "region=a&region=b", "replay=2", Array.from({ length: 21 }, () => "token=A").join("&")])
      expect(q(s), s).toBeNull();
  });
});

describe("Demo replay: the real ranker on the fixed sample batch", () => {
  const now = new Date(REPLAY_NOW);
  const brief = (s: string) => buildBrief(q(s)!.profile, REPLAY_EVENTS, now, true);
  it("someone who watches tokens (follows JUP, holds BONK) is notified about the JUP withdrawal", () => {
    const b = brief("token=JUP&hold=BONK:500");
    expect(b.push).toBe("sample_jup_withdrawal");
    expect(b.items[0]!.push).toBe(true);
    expect(b.sample).toBe(true);
  });
  it("someone with video skills in Nigeria is notified about the bounty", () => {
    expect(brief("skill=Video&region=Nigeria").push).toBe("sample_bounty_video");
  });
  it("a repo on @solana/kit 2 is notified about Kit 3", () => {
    expect(brief("pkg=@solana/kit:2").push).toBe("sample_sdk_kit3");
  });
  it("a quiet profile gets no notification", () => {
    const b = brief("");
    expect(b.push).toBeNull();
    expect(b.items.every((i) => !i.push)).toBe(true);
  });
  it("every item has reasons, the push first", () => {
    const b = brief("token=JUP&hold=BONK:500");
    for (const i of b.items) expect(i.reasons.length).toBeGreaterThan(0);
    expect(b.items.length).toBeLessThanOrEqual(MAX_ITEMS);
  });
});

describe("GET /brief over stored events", () => {
  it("loads what the brief can show and ranks it", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), H = 3_600_000;
    const ins = raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)");
    ins.run("fresh", "price_move", iso(now - H), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 20 }), null, null, iso(now));
    ins.run("old", "price_move", iso(now - 8 * 24 * H), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 20 }), null, null, iso(now));
    ins.run("closed", "opportunity", iso(now - 24 * H), JSON.stringify({}), JSON.stringify({ source: "superteam", title: "T" }), iso(now - H), JSON.stringify({ skills: ["Video"] }), iso(now));
    ins.run("open", "opportunity", iso(now - 30 * 24 * H), JSON.stringify({}), JSON.stringify({ source: "superteam", title: "T" }), iso(now + 48 * H), JSON.stringify({ skills: ["Video"] }), iso(now));
    expect((await loadBriefEvents(env, new Date(now))).map((e) => e.id).sort()).toEqual(["fresh", "open"]);
    const res = await worker.fetch(new Request("https://x/brief?token=JUP&skill=Video"), env);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { push: string; items: { event: { id: string } }[] };
    expect(body.push).toBe("fresh");
    expect(body.items.map((i) => i.event.id).sort()).toEqual(["fresh", "open"]);
    expect((await worker.fetch(new Request("https://x/brief?nope=1"), env)).status).toBe(400);
    const replay = (await (await worker.fetch(new Request("https://x/brief?replay=1&token=JUP"), env)).json()) as { sample: boolean; push: string };
    expect(replay).toMatchObject({ sample: true, push: "sample_jup_withdrawal" });
  });
});

describe("br1 fix: reasons only for what is shown", () => {
  it("the first 30 get the same reasons and runner-up as a full ranking", async () => {
    const { rank } = await import("../src/ranker");
    const now = new Date("2026-12-14T12:00:00.000Z"), H = 3_600_000;
    const events = Array.from({ length: 80 }, (_, i) => ({
      id: `op_${String(i).padStart(3, "0")}`, type: "opportunity" as const, observedAt: new Date(now.getTime() - i * H).toISOString(),
      deadline: new Date(now.getTime() + (10 + i) * H).toISOString(), subject: { listingSlug: `s${i}` },
      evidence: { source: "superteam" as const, title: `T${i}` }, requirements: { skills: ["Video"], eligibility: "Anyone ".repeat(40 + i) },
    }));
    const profile = q("skill=Video&token=JUP")!.profile;
    const full = rank(profile, events, now), cut = rank(profile, events, now, { reasonsFor: { first: 30 } });
    expect(cut.feed).toEqual(full.feed);
    expect(cut.push).toEqual(full.push);
    expect(cut.runnerUp).toEqual(full.runnerUp);
    const shown = full.feed.slice(0, 30).map((e) => e.id);
    expect(Object.keys(cut.reasons).sort()).toEqual([...shown].sort());
    for (const id of shown) expect(cut.reasons[id]).toEqual(full.reasons[id]);
    const b = buildBrief(profile, events, now, false);
    for (const i of b.items) expect(i.reasons).toEqual(full.reasons[i.event.id]);
  });
});

describe("br2 fix: a busy market week does not push open listings out", () => {
  it("600 recent price rows still leave an older open listing in the load", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const now = Date.now(), iso = (ms: number) => new Date(ms).toISOString(), H = 3_600_000;
    const ins = raw.prepare("INSERT INTO events (id,type,observed_at,subject,evidence,deadline,requirements,created_at) VALUES (?,?,?,?,?,?,?,?)");
    for (let i = 0; i < 600; i++) ins.run(`pm_${i}`, "price_move", iso(now - i * 60_000), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 1 }), null, null, iso(now));
    ins.run("open", "opportunity", iso(now - 20 * 24 * H), "{}", JSON.stringify({ source: "superteam", title: "T" }), iso(now + 48 * H), JSON.stringify({ skills: ["Video"] }), iso(now));
    const ids = (await loadBriefEvents(env, new Date(now))).map((e) => e.id);
    expect(ids).toContain("open");
    expect(ids.length).toBe(301);
    expect(parseBriefQuery(new URLSearchParams("skill=Vi%C2%85deo"))).toBeNull();
  });
});
