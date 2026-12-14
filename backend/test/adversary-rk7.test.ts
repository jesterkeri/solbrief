import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { toEvent } from "../src/collectors/superteam";
import type { Event } from "../src/types";

// Adversary pass rk7. Events are built with the repo's own collector (toEvent), so the title is
// cut by the collector exactly as in production.
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: ["BONK"], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };
const wellFormed = (s: string) => (s as unknown as { isWellFormed(): boolean }).isWellFormed();

describe("adversary rk7", () => {
  // Renamed after adversary rk32 (disclosed): the collector now cuts between whole characters, so it no
  // longer cuts through the emoji; the test checks the end-to-end result for an emoji at the cut point.
  it("a long listing title with an emoji at the collector's cut point never puts a broken character in the runner-up line", async () => {
    // 199 letters then an emoji: the 200 bound falls inside the emoji.
    const title = "a".repeat(199) + "\u{1F680} launch";
    const opp = await toEvent({ slug: "emoji-title", title, type: "bounty", publishedAt: ago(30), skills: [{ skills: "Video", subskills: [] }] });
    const move: Event = { id: "pm", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 12 } };
    const r = rank(base, [move, opp], now);
    expect(r.push?.id).toBe("pm");
    expect(r.runnerUp).toBeDefined();
    expect(wellFormed(r.runnerUp!)).toBe(true);
  });
});
