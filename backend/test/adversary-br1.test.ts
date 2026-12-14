import { describe, expect, it } from "vitest";
import { buildBrief, MAX_ITEMS, parseBriefQuery } from "../src/brief";
import type { Event } from "../src/types";
import { ms } from "./support/budget";

// Adversary pass br1 on GET /brief. Spec (brief): "It runs on Cloudflare Workers Free: 10 ms CPU per
// request is the budget; one D1 query." The load returns up to 600 events, the response shows at most 30,
// and a stored listing carries up to 1,000 characters of eligibility text (superteam.ts eligibilityOf).
// rank() builds the reasons, which quote and grapheme-segment that text, for every event it keeps, not
// only for the 30 the response returns.
const skills = Array.from({ length: 30 }, (_, i) => `Skill${i}`);
const profile = () => parseBriefQuery(new URLSearchParams(skills.map((s) => "skill=" + s).join("&") + "&region=Nigeria"))!.profile;
const listings = (n: number, now: Date): Event[] =>
  Array.from({ length: n }, (_, i) => ({
    id: "opp" + i, type: "opportunity", observedAt: new Date(now.getTime() - i * 60_000).toISOString(),
    deadline: new Date(now.getTime() + (24 + i) * 3_600_000).toISOString(),
    subject: { listingSlug: "s" + i },
    evidence: { source: "superteam", title: "T".repeat(200), listingType: "bounty" },
    requirements: { skills: skills.slice(0, 10), region: ["Nigeria"], eligibility: "The application asks: " + "q".repeat(979) },
  }));
const best = (p: ReturnType<typeof profile>, ev: Event[], now: Date) => {
  buildBrief(p, ev, now, false); // warm up
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    JSON.stringify(buildBrief(p, ev, now, false));
    runs.push(performance.now() - t0);
  }
  return Math.min(...runs);
};

describe("br1: wall-clock cost of one live /brief", () => {
  it("a full 600-event load of matching listings with 1,000-character eligibility is built in under 10 ms wall clock (40 ms on CI)", () => {
    const now = new Date();
    expect(best(profile(), listings(600, now), now)).toBeLessThan(ms(10));
  });
  it("100 matching listings with 1,000-character eligibility are built in under 10 ms wall clock (40 ms on CI)", () => {
    const now = new Date();
    expect(best(profile(), listings(100, now), now)).toBeLessThan(ms(10));
  });
  it("listing text is grapheme-segmented only for the events the response shows (at most 30), not for all 600", () => {
    const now = new Date();
    const proto = Intl.Segmenter.prototype as unknown as { segment: (s: string) => unknown };
    const orig = proto.segment;
    let n = 0;
    proto.segment = function (this: Intl.Segmenter, s: string) { n++; return orig.call(this, s); };
    try {
      const b = buildBrief(profile(), listings(600, now), now, false);
      expect(b.items.length).toBe(MAX_ITEMS);
      expect(n).toBeLessThanOrEqual(MAX_ITEMS);
    } finally {
      proto.segment = orig;
    }
  });
});
