import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import type { Event } from "../src/types";

// Constructed inputs reproducing Codex ranker r4's finding: a quote must never silently lose a character.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };
const opp = (over: Partial<Event> & { title?: string; eligibility?: string }): Event => ({
  id: "op", type: "opportunity", observedAt: ago(30), subject: {},
  evidence: { source: "superteam", title: over.title ?? "T", listingType: "bounty" },
  requirements: { skills: ["Video"], region: ["Global"], ...(over.eligibility ? { eligibility: over.eligibility } : {}) },
});

describe("codex ranker r4: a removed character is marked, never silently dropped", () => {
  it("an unpaired surrogate inside the eligibility text shows as an ellipsis in the quote", () => {
    const why = rank(base, [opp({ eligibility: "No\uD800t eligible" })], now).reasons.op!.join(" ");
    expect(why).toContain('the listing asks: "No…t eligible"');
    expect(why).not.toContain('"Not eligible"');
  });
  // Renamed after adversary rk32 (disclosed): collectors no longer cut through a character; this is a stored
  // title ending in an unpaired surrogate (a row written before that, or by any other writer).
  it("a stored title ending in an unpaired surrogate shows an ellipsis in the runner-up line", () => {
    const move: Event = { id: "pm", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } };
    const r = rank({ ...base, followedTokens: ["BONK"] }, [move, opp({ title: "Launch week \uD83D" })], now);
    expect(r.push?.id).toBe("pm");
    expect(r.runnerUp).toContain('"Launch week …"');
  });
});
