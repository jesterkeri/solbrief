import { describe, expect, it } from "vitest";
import { parseRegistration, register, type Profile } from "../src/devices";
import { sendPushes } from "../src/push";
import { rank } from "../src/ranker";
import type { Env, Event } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00.000Z");
const H = 3_600_000;

describe("adversary ps7: many phones with history against rank() over all events", () => {
  it("each phone gets exactly the push rank() picks for its own profile and history", async () => {
    const tokens = ["JUP", "jup ", "BONK", " Jup", "\tbonk", "WIF", "K", "K", "I"];
    const skills = ["Video", " design", "Rust", "ÉCOLE", "\tvideo", "k", "K", "i̇"];
    let seed = 99;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    let pushes = 0, mism = 0;
    for (let round = 0; round < 150; round++) {
      const { db, raw } = makeD1();
      const env = { DB: db } as Env;
      const ev: Event[] = [];
      const iso = (ms: number) => new Date(ms).toISOString();
      for (let i = 0; i < 25; i++) {
        const k = rnd(4), off = (rnd(400) - 12) * 15 * 60_000 + (rnd(3) - 1) * 1000;
        const at = iso(NOW.getTime() - off);
        let e: Event;
        if (k === 0) e = { id: `pm${i}`, type: "price_move", observedAt: at, subject: { token: tokens[rnd(9)]! }, evidence: { source: "coingecko", pctMove: rnd(100) - 50 } };
        else if (k === 1) e = { id: `lq${i}`, type: "liquidity_withdrawal", observedAt: at, subject: { ...(rnd(4) ? { token: tokens[rnd(9)]! } : {}), pool: `Pool${rnd(3)}AAAAAAAAAAAAAAAAAAAA` }, evidence: { source: "coingecko", amountUsd: rnd(2_000_000) } };
        else if (k === 2) e = { id: `op${i}`, type: "opportunity", observedAt: at, subject: { listingSlug: `s${i}` }, evidence: { source: rnd(4) === 0 ? "web" : "superteam", title: `T${i}` }, ...(rnd(4) ? { deadline: iso(NOW.getTime() + (rnd(400) - 20) * 15 * 60_000) } : {}), requirements: { skills: [skills[rnd(8)]!, skills[rnd(8)]!].slice(0, 1 + rnd(2)), region: [["Global"], [], ["Nigeria"], ["nigeria "]][rnd(4)]! } };
        else e = { id: `sdk${i}`, type: "sdk_major", observedAt: at, subject: { pkg: ["@solana/kit", "@coral-xyz/anchor", "constructor"][rnd(3)]! }, evidence: { source: "npm", major: 1 + rnd(4) } };
        ev.push(e);
        raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`)
          .run(e.id, e.type, e.observedAt, JSON.stringify(e.subject), JSON.stringify(e.evidence), e.deadline ?? null, e.requirements ? JSON.stringify(e.requirements) : null, e.observedAt);
      }
      const phones: { token: string; p: Profile; hist: string[] }[] = [];
      for (let n = 0; n < 6; n++) {
        const token = `ExponentPushToken[phone${round}x${n}aaaa]`;
        const sk = [0, 1, 2].map(() => ["video", "Design", "rust", "école", "k", "i̇", "K"][rnd(7)]!).filter((_, i) => i <= rnd(3));
        const p: Profile = { followedTokens: [["JUP", "bonk", "WIF", "K", "I"][rnd(5)]!].filter(() => rnd(4) > 0), followedPools: rnd(2) ? ["Pool1AAAAAAAAAAAAAAAAAAAA"] : [], holdings: rnd(2) ? { BONK: 5000 } : {}, skills: [...new Set(sk)], ...(rnd(2) ? { region: "Nigeria" } : {}), declaredPackages: rnd(2) ? { "@solana/kit": 1 + rnd(3) } : {} };
        const reg = parseRegistration({ token, profile: p });
        expect(reg).not.toBeNull();
        await register(env, reg!, new Date(NOW.getTime() - 3 * H));
        const hist = ev.filter(() => rnd(6) === 0).map((e) => e.id);
        for (const id of hist) raw.prepare("INSERT INTO pushes (token, event_id, push_id, sent_at, status) VALUES (?,?,?,?,?)").run(token, id, "old", iso(NOW.getTime() - 5 * H), "sent");
        phones.push({ token, p: reg!.profile, hist });
      }
      const sent = new Map<string, string>();
      const f = (async (_u: string, init: RequestInit) => {
        const msgs = JSON.parse(init.body as string);
        for (const m of msgs) sent.set(m.to, m.data.eventId);
        return new Response(JSON.stringify({ data: msgs.map((_: unknown, i: number) => ({ status: "ok", id: `t${i}` })) }));
      }) as unknown as typeof fetch;
      await sendPushes(env, NOW, f);
      for (const ph of phones) {
        const want = rank({ ...ph.p, pushedEventIds: ph.hist }, ev, NOW).push?.id;
        if (want) pushes++;
        if (sent.get(ph.token) !== want) { mism++; console.log("MISMATCH", round, ph.token, sent.get(ph.token), want, JSON.stringify(ph.p)); }
      }
      raw.close();
    }
    expect(pushes).toBeGreaterThan(40);
    expect(mism).toBe(0);
  });
});
