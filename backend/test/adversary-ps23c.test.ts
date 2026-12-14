import { expect, it } from "vitest";
import { pushHolds, rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Kept from adversary pass ps23c, which found no counterexample (a passing guard, not a proven defect);
// renamed pushChangeTimes -> pushCheckTimes and given a 120 s timeout for full-suite runs.
// Fuzz: the push is the same at both ends and at every pushCheckTimes instant, yet differs somewhere between.
// Ported to pushHolds (Codex push r9 F1, disclosed): pushCheckTimes and its ranking under a cap were
// replaced by an exact check that `id` is the push at every millisecond; the generator is unchanged; the premise is now pushHolds.

const HOUR = 3_600_000;
let seed = 12345;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
it("fuzz: no instant between the readings has a different push when ends and change times agree", () => {
  const T0 = Date.parse("2026-12-13T12:00:00.000Z");
  const user: UserProfile = { followedTokens: ["JUP"], followedPools: ["p1"], holdings: { JUP: 300, BONK: 900 }, skills: ["rust", "design"], region: "Nigeria", declaredPackages: { a: 1 }, pushedEventIds: [] };
  let found: unknown;
  for (let iter = 0; iter < 4000 && !found; iter++) {
    const n = 1 + Math.floor(rnd() * 5);
    const evs: Event[] = [];
    const len = pick([50, 2000, 600_000, 3 * HOUR, 30 * HOUR]);
    const from = T0, to = T0 + len;
    for (let i = 0; i < n; i++) {
      const kind = pick(["opp", "opp", "opp", "move", "sdk", "web"]);
      const at = T0 + Math.floor((rnd() * 10 - 3) * len) - (rnd() < 0.4 ? pick([24, 48, 168, 20, 100]) * HOUR : 0);
      const id = "e" + pick(["a", "b", "c", "d", "e", "f"]) + i;
      const base = { id, observedAt: new Date(at).toISOString(), subject: {} as Event["subject"], evidence: { source: "superteam" } as Event["evidence"] };
      if (kind === "opp" || kind === "web") {
        const dl = rnd() < 0.2 ? undefined : new Date(T0 + Math.floor((rnd() * 8 - 0.5) * pick([HOUR, 24 * HOUR, 100 * HOUR, 200 * HOUR]))).toISOString();
        evs.push({ ...base, type: "opportunity", evidence: { source: kind === "web" ? "web" : "superteam" }, ...(dl ? { deadline: dl } : {}),
          requirements: { skills: rnd() < 0.5 ? ["rust", "design"] : ["rust"], region: pick([[], ["global"], ["nigeria"], ["kenya"]]) } } as Event);
      } else if (kind === "move") {
        evs.push({ ...base, type: pick(["price_move", "liquidity_withdrawal"] as const), subject: { token: pick(["JUP", "BONK", "JUP"]), pool: "p1" }, evidence: { source: "coingecko", pctMove: 8 + rnd() * 20, amountUsd: 25000 + rnd() * 90000 } } as Event);
      } else evs.push({ ...base, type: "sdk_major", subject: { pkg: "a" }, evidence: { source: "npm", major: 2 } } as Event);
    }
    const id = (t: number) => rank(user, evs, new Date(t), { reasonsFor: "push" }).push?.id;
    const a = id(from), b = id(to);
    if (a !== b) continue;
    if (a === undefined || !pushHolds(user, evs, a, from, to)) continue;
    // sample between
    const samples = new Set<number>();
    for (let k = 0; k < 400; k++) samples.add(from + Math.floor(rnd() * (len + 1)));
    for (const e of evs) for (const c of [Date.parse(e.observedAt), Date.parse(e.observedAt) - 300000, Date.parse(e.observedAt) + 24 * HOUR, Date.parse(e.observedAt) + 48 * HOUR, Date.parse(e.observedAt) + 168 * HOUR]) for (const d of [-3, -2, 2, 3, -1000, 1000, 60000, -60000]) samples.add(c + d);
    for (const t of samples) if (t > from && t < to && id(t) !== a) { found = { evs, from, to, t, a, got: id(t) }; break; }
  }
  expect(found).toBeUndefined();
}, 120_000);
