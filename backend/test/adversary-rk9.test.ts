import { describe, expect, it } from "vitest";
import { rank, type UserProfile } from "../src/ranker";
import { toEvent } from "../src/collectors/superteam";
import type { Event } from "../src/types";

// Adversary pass rk9. Events are built with the repo's own collector (toEvent).
const now = new Date("2026-12-11T12:00:00Z");
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
const ahead = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
const base: UserProfile = { followedTokens: [], followedPools: [], holdings: {}, skills: ["video"], declaredPackages: {}, pushedEventIds: [] };
const listing = (requirements: string) => toEvent({ slug: "q", title: "T", type: "bounty", publishedAt: ago(1), deadline: ahead(12), requirements, region: "Global", skills: [{ skills: "Video", subskills: [] }] });
const quoted = (why: string) => /the listing asks: "(.*?)"\. It closes/s.exec(why)?.[1];

describe("adversary rk9", () => {
  it("DEFECT 1: a multi-line requirements text is quoted exactly, or the change is marked with an ellipsis", async () => {
    const src = "Open to Nigeria only.\n\nNo agencies.\n- Portfolio required";
    const e = await listing(src);
    expect(e.requirements?.eligibility).toBe(src); // the collector keeps the text as the listing states it
    const why = rank(base, [e], now).reasons[e.id]!.join(" ");
    const q = quoted(why)!;
    expect(q).toBeDefined();
    expect(q === src || q.includes("…")).toBe(true);
  });

  it("DEFECT 2: cutting the quote at 120 never leaves half of a flag emoji", async () => {
    const src = "a".repeat(118) + "\u{1F1F3}\u{1F1EC} Nigeria only, see the rules";
    const e = await listing(src);
    const q = quoted(rank(base, [e], now).reasons[e.id]!.join(" "))!;
    const shown = q.replace(/…$/, "");
    // a lone regional indicator (U+1F1E6..U+1F1FF) renders as a stray letter, not as a country flag
    expect(/(?<![\u{1F1E6}-\u{1F1FF}])[\u{1F1E6}-\u{1F1FF}](?![\u{1F1E6}-\u{1F1FF}])/u.test(shown)).toBe(false);
  });
});

describe("adversary rk9 coverage gaps (pass today; mutation showed no existing test guards these)", () => {
  const sdk = (h: number): Event => ({ id: "sdk", type: "sdk_major", observedAt: ago(h), subject: { pkg: "@solana/kit" }, evidence: { source: "npm", major: 3 } });
  const dev = { ...base, declaredPackages: { "@solana/kit": 2 } };
  it("an SDK major pushes at 167 hours old and not at 169 (the exact 168-hour boundary is in ranker-boundaries)", () => {
    expect(rank(dev, [sdk(167)], now).push?.id).toBe("sdk");
    expect(rank(dev, [sdk(169)], now).push).toBeUndefined();
    expect(rank(dev, [sdk(169)], now).feed).toHaveLength(1);
  });
  it("feed order: a followed event comes before a held-only event even when the held-only one scores higher", () => {
    const stale: Event = { id: "followed", type: "price_move", observedAt: ago(60), subject: { token: "JUP" }, evidence: { source: "coingecko", pctMove: 8 } };
    const held: Event = { id: "held", type: "price_move", observedAt: ago(0), subject: { token: "BONK" }, evidence: { source: "coingecko", pctMove: 30 } };
    const u = { ...base, followedTokens: ["JUP"], holdings: { BONK: 5000 } };
    // followed scores 40+12.5=52.5, held-only 15+30+10=55 (higher), yet it must come second
    expect(rank({ ...u, pushedEventIds: [] }, [held, stale], now).feed.map((e) => e.id)).toEqual(["followed", "held"]);
  });
  it("the eligibility quote is cut at 120 characters with an ellipsis", async () => {
    const e = await listing("x".repeat(300));
    expect(quoted(rank(base, [e], now).reasons[e.id]!.join(" "))).toBe("x".repeat(119) + "…");
  });
});
