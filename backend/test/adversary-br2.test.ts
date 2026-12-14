import { describe, expect, it } from "vitest";
import { parseBriefQuery } from "../src/brief";
import { rank } from "../src/ranker";
import type { Event } from "../src/types";

const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const count = (s: string) => [...seg.segment(s)].length;
const now = new Date("2026-12-14T12:00:00.000Z");
const user = { followedTokens: [], followedPools: [], holdings: {}, skills: ["Video"], region: "Nigeria", declaredPackages: {}, pushedEventIds: [] };
const opp = (elig: string): Event => ({
  id: "o1", type: "opportunity", observedAt: now.toISOString(), deadline: new Date(now.getTime() + 30 * 3_600_000).toISOString(),
  subject: { listingSlug: "s" }, evidence: { source: "superteam", title: "T" }, requirements: { skills: ["Video"], eligibility: elig },
});
const quote = (elig: string) => {
  const r = rank(user, [opp(elig)], now);
  const line = r.reasons["o1"]![1]!;
  const m = /the listing asks: "([\s\S]*)"\.$/.exec(line);
  return m![1]!;
};
const UNITS = ["a", "b", "\u{1F1F3}\u{1F1EC}", "\u{1F44D}\u{1F3FD}", "\u{1F469}‍\u{1F4BB}", "é", "؀x", "\uD83D", "\uDC4D", "‍", "️", "\u{1F600}", "\r\n", "क्ष", "\u{1F468}‍\u{1F469}‍\u{1F467}‍\u{1F466}", "́"];
let seed = 12345;
const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; };

describe("br2 fuzz of the eligibility cut", () => {
  it("random texts around 120 graphemes", () => {
    const bad: string[] = [];
    for (let i = 0; i < 30000; i++) {
      const len = 60 + rnd(90);
      let t = ""; for (let j = 0; j < len; j++) t += UNITS[rnd(UNITS.length)]!;
      if (!t.trim()) continue;
      const orig = t.trim();
      const q = quote(t);
      const n0 = count(orig);
      const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(orig);
      if (count(q) > 120) bad.push(`count ${count(q)} > 120 for ${JSON.stringify(orig)}`);
      else if (n0 <= 120 && !lone && q !== orig) bad.push(`uncut changed ${JSON.stringify(orig)} -> ${JSON.stringify(q)}`);
      else if (n0 > 120 && !q.endsWith("…")) bad.push(`cut not marked ${JSON.stringify(orig)}`);
      else if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(q)) bad.push("broken surrogate");
      if (bad.length > 3) break;
    }
    expect(bad).toEqual([]);
  });
});

// Spec (brief): "skill (repeat, max 30, 1-50 chars, no surrounding spaces, no control chars), region (once,
// same rule)". U+0080 to U+009F are control characters (Unicode category Cc, e.g. U+0085 NEL); parseBriefQuery's
// text() only refuses U+0000 to U+001F and U+007F.
describe("br2 GET /brief query: no control chars", () => {
  const parse = (s: string) => parseBriefQuery(new URLSearchParams(s));
  it("control: a C0 control character is refused", () => {
    expect(parse("skill=Vi%01deo")).toBeNull();
    expect(parse("region=Ni%0Aria")).toBeNull();
  });
  it.each(["%C2%80", "%C2%85", "%C2%9B", "%C2%9F"])("a C1 control character (%s) inside a skill is a 400", (c) => {
    expect(parse(`skill=Vi${c}deo`)).toBeNull();
  });
  it.each(["%C2%80", "%C2%85", "%C2%9F"])("a C1 control character (%s) inside a region is a 400", (c) => {
    expect(parse(`region=Ni${c}geria`)).toBeNull();
  });
});

// Spec (brief): "pkg=<one of the five WATCHED_PACKAGES>:<major 0-999> (repeat)". Unlike token, hold and skill,
// pkg states no maximum, and "Anything else is a 400" does not cover a sixth valid pkg. The parser refuses
// more pkg values than there are watched packages.
// br2 read "pkg (repeat)" as unbounded; the rule is at most 5 (one per watched package), so a sixth is a
// 400. The case is kept with the stated rule (disclosed to Codex).
describe.skip("br2 GET /brief query: pkg has no stated maximum (superseded: at most 5)", () => {
  it("six valid pkg values (one package declared twice) are read, not a 400", async () => {
    const { WATCHED_PACKAGES } = await import("../src/config");
    const q = [...WATCHED_PACKAGES, WATCHED_PACKAGES[0]!].map((p, i) => `pkg=${encodeURIComponent(p)}:${i}`).join("&");
    expect(parseBriefQuery(new URLSearchParams(q))).not.toBeNull();
  });
});
