import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Adversary pass rk5. CONSTRUCTED inputs shaped like collector output (src/collectors/*.ts).
const now = new Date("2026-12-11T12:00:00Z");
let seed = 12345;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = <T,>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const iso = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const toks = ["JUP", "BONK", "SOL"];
const gen = (i: number): Event => {
  const t = pick(["price_move", "liquidity_withdrawal", "opportunity", "opportunity", "sdk_major"] as const);
  const h = -rnd() * 200;
  if (t === "price_move") return { id: "e" + i, type: t, observedAt: iso(h), subject: { token: pick(toks) }, evidence: { source: "coingecko", pctMove: (rnd() - 0.5) * 60 } };
  if (t === "liquidity_withdrawal") return { id: "e" + i, type: t, observedAt: iso(h), subject: { token: pick(toks), pool: "p" + pick(toks) }, evidence: { source: "coingecko", amountUsd: rnd() * 200_000 } };
  if (t === "sdk_major") return { id: "e" + i, type: t, observedAt: iso(h), subject: { pkg: pick(["a", "b"]) }, evidence: { source: "npm", major: 2 + Math.floor(rnd() * 3) } };
  const web = rnd() < 0.3;
  return { id: "e" + i, type: t, observedAt: iso(h), ...(rnd() < 0.8 ? { deadline: iso(rnd() * 400 - 5) } : {}), subject: {},
    evidence: { source: web ? "web" : "superteam", title: "T" + i },
    ...(web ? {} : { requirements: { skills: [pick(["Video", "Rust", "Design"]), pick(["Video", "Rust", "Design"])], ...(rnd() < 0.7 ? { region: [pick(["Global", "Nigeria", "Kenya"])] } : {}) } }) };
};
describe("adversary rk5 fuzz", () => {
  it("invariants hold on random collector-shaped batches", () => {
    for (let n = 0; n < 3000; n++) {
      const evs = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, i) => gen(i));
      const u: UserProfile = { followedTokens: rnd() < 0.5 ? [pick(toks)] : [], followedPools: rnd() < 0.3 ? ["p" + pick(toks)] : [], holdings: rnd() < 0.5 ? { [pick(toks)]: rnd() * 5000 } : {},
        skills: rnd() < 0.7 ? [pick(["video", "design", "rust"])] : [], region: pick(["Nigeria", undefined, "Kenya"]), remoteOk: false, declaredPackages: rnd() < 0.5 ? { a: 2 } : {}, pushedEventIds: rnd() < 0.2 ? ["e0"] : [] };
      const r = rank(u, evs, now);
      const txt = JSON.stringify([r.reasons, r.runnerUp]);
      expect(txt, JSON.stringify({ u, evs })).not.toMatch(/NaN|Infinity|\de[+-]\d/);
      if (r.push) {
        expect(r.feed[0]).toBe(r.push);
        expect(u.pushedEventIds).not.toContain(r.push.id);
        expect(r.push.evidence.source).not.toBe("web");
        if (r.push.type === "price_move" || r.push.type === "liquidity_withdrawal") expect((now.getTime() - Date.parse(r.push.observedAt)) / 3.6e6).toBeLessThanOrEqual(48);
      }
      const rev = rank(u, [...evs].reverse(), now);
      expect(JSON.stringify(rev)).toBe(JSON.stringify(r));
      // tiers: web last, held-only before web
      const idx = (id: string) => r.feed.findIndex((e) => e.id === id);
      const webs = r.feed.filter((e) => e.evidence.source === "web").map((e) => idx(e.id));
      const nonweb = r.feed.filter((e) => e.evidence.source !== "web").map((e) => idx(e.id));
      if (webs.length && nonweb.length) expect(Math.min(...webs)).toBeGreaterThan(Math.max(...nonweb));
      expect(new Set(r.feed.map((e) => e.id)).size).toBe(r.feed.length);
    }
  });
});
