import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

const now = new Date("2026-12-11T12:00:00Z");
let seed = 987;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const iso = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const toks = ["JUP", "BONK", "SOL"];
const gen = (i: number): Event => {
  const t = pick(["price_move", "liquidity_withdrawal", "opportunity", "opportunity", "sdk_major"] as const);
  const h = rnd() < 0.1 ? rnd() * 3 : rnd() < 0.1 ? "bad" as unknown as number : -rnd() * 120;
  const at = typeof h === "string" ? h : iso(h);
  if (t === "price_move") return { id: "e" + i, type: t, observedAt: at, subject: { token: pick(toks) }, evidence: { source: "coingecko", pctMove: (rnd() - 0.5) * 50 } };
  if (t === "liquidity_withdrawal") return { id: "e" + i, type: t, observedAt: at, subject: { token: pick(toks), pool: "p" + pick(toks) }, evidence: { source: "coingecko", amountUsd: rnd() * 200_000 } };
  if (t === "sdk_major") return { id: "e" + i, type: t, observedAt: at, subject: { pkg: pick(["a", "b"]) }, evidence: { source: "npm", major: 2 + Math.floor(rnd() * 3) } };
  const web = rnd() < 0.3;
  return { id: "e" + i, type: t, observedAt: at, ...(rnd() < 0.8 ? { deadline: iso(rnd() * 400 - 5) } : {}), subject: {},
    evidence: { source: web ? "web" : "superteam", title: "T" + i },
    ...(web ? {} : { requirements: { skills: [pick(["Video", "Rust", "Design"]), pick(["Video", "Rust", "Design"])], ...(rnd() < 0.7 ? { region: [pick(["Global", "Nigeria", "Kenya"])] } : {}), eligibility: pick(["", "not specified", "US only", "x".repeat(130)]) } }) };
};

describe("adversary rk10 metamorphic", () => {
  it("removing a non-push event never changes the push, and the feed loses exactly that event", () => {
    for (let n = 0; n < 4000; n++) {
      const evs = Array.from({ length: 2 + Math.floor(rnd() * 7) }, (_, i) => gen(i));
      const u: UserProfile = { followedTokens: rnd() < 0.5 ? [pick(toks)] : [], followedPools: rnd() < 0.3 ? ["p" + pick(toks)] : [], holdings: rnd() < 0.5 ? { [pick(toks)]: rnd() * 5000 } : {},
        skills: rnd() < 0.7 ? [pick(["video", "design", "rust"])] : [], region: pick(["Nigeria", undefined, "Kenya"]), declaredPackages: rnd() < 0.5 ? { a: 2 } : {}, pushedEventIds: rnd() < 0.2 ? ["e0"] : [] };
      const r = rank(u, evs, now);
      for (const x of r.feed) {
        if (x === r.push) continue;
        const r2 = rank(u, evs.filter((e) => e.id !== x.id), now);
        const ctx = JSON.stringify({ u, evs, removed: x.id });
        expect(r2.push?.id, ctx).toBe(r.push?.id);
        expect(r2.feed.map((e) => e.id), ctx).toEqual(r.feed.map((e) => e.id).filter((id) => id !== x.id));
      }
      // marking a non-push event as already pushed must not move the push
      for (const x of r.feed) {
        if (x === r.push) continue;
        const r3 = rank({ ...u, pushedEventIds: [...u.pushedEventIds, x.id] }, evs, now);
        expect(r3.push?.id, JSON.stringify({ u, evs, marked: x.id })).toBe(r.push?.id);
      }
      // reasons exist for every feed event and nothing else
      expect(Object.keys(r.reasons).sort()).toEqual(r.feed.map((e) => e.id).sort());
      for (const e of r.feed) expect(r.reasons[e.id]!.length).toBeGreaterThan(0);
    }
  });
});

import { toEvent } from "../src/collectors/superteam";

const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk10 quotes and fields", () => {
  it("DEFECT 1: a title the collector cut between the two halves of a flag is not quoted as a stray regional indicator", async () => {
    // Collector keeps title.slice(0, 200) in UTF-16 units: 198 letters + the first flag half (2 units) ends exactly at 200.
    const title = "a".repeat(198) + "\u{1F1F3}\u{1F1EC} launch week";
    const opp = await toEvent({ slug: "flag-title", title, type: "bounty", publishedAt: ago(30), skills: [{ skills: "Video", subskills: [] }] });
    // Changed after Codex ranker r5 (was: the collector stores a title ending in the lone first half):
    // the collector now cuts between whole characters and marks the cut, so the ranker quotes it as is.
    expect(opp.evidence.title).toBe("a".repeat(198) + "\u2026");
    const move: Event = { id: "pm", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } };
    const r = rank(base, [move, opp], now);
    expect(r.push?.id).toBe("pm");
    const q = /"(a+[^"]*)"/.exec(r.runnerUp!)![1]!;
    // a lone regional indicator renders as a stray letter, not a flag
    const lone = /(?<![\u{1F1E6}-\u{1F1FF}])[\u{1F1E6}-\u{1F1FF}](?![\u{1F1E6}-\u{1F1FF}])/u.test(q.replace(/…$/, ""));
    expect(lone).toBe(false);
  });

});
