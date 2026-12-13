import { describe, it, expect } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { toEvent } from "../src/collectors/superteam";
import type { Event } from "../src/types";

const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const user: UserProfile = { followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: ["Video"], declaredPackages: {}, pushedEventIds: [] };

describe("adversary rk4", () => {
  it("a real collector event with no stated eligibility is not described as the listing asking something", async () => {
    // Built with the repo's own collector: no requirements text and no eligibility questions. Changed after
    // adversary rk14 (was: the collector stores "not specified"): it now stores no eligibility at all.
    const e = await toEvent({ slug: "no-elig", title: "T", type: "bounty", publishedAt: ago(1), deadline: ahead(12), skills: [{ skills: "Video", subskills: [] }] });
    expect(e.requirements?.eligibility).toBeUndefined();
    const r = rank(user, [e], now);
    const text = r.reasons[e.id]!.join(" ");
    expect(text).not.toMatch(/the listing asks: "not specified"/);
  });

  it("a malformed observedAt never prints NaN in the runner-up line", () => {
    const opp: Event = { id: "op", type: "opportunity", observedAt: ago(1), deadline: ahead(6), subject: {}, evidence: { source: "superteam", title: "T" }, requirements: { skills: ["Video"] } };
    const bad: Event = { id: "pm", type: "price_move", observedAt: "garbage", subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 9 } };
    const r = rank(user, [opp, bad], now);
    expect(r.runnerUp ?? "").not.toMatch(/NaN/);
  });
});
