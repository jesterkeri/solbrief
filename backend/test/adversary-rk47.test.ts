import { describe, expect, it } from "vitest";
import { toEvent } from "../src/collectors/superteam";
import { ms } from "./support/budget";

// Adversary pass rk47. Spec (brief): "Hostile but collector-shaped input (any JSON within the response
// cap) must cost at most its own item, never the whole response, a crash, a CPU stall ...". The repo
// states a 10 ms CPU budget for hostile pages (adversary-r8-discovery.test.ts). A Superteam detail within
// the 512 KB cap can carry about 2,200 application questions; only 10 are ever stored, but the collector
// cuts every one of them (grapheme segmentation up to 200 each), so one detail costs about 100 ms of CPU
// and the run's 35 details several seconds.
describe("rk47: a detail with thousands of application questions costs CPU only for the ones it keeps", () => {
  it("toEvent of a 470 KB detail with 2,200 questions of 201 characters takes under 30 ms wall clock (120 ms on CI)", async () => {
    const q = (i: number) => ({ question: "q".repeat(200) + (i % 10) });
    const detail = JSON.parse(JSON.stringify({ slug: "a", eligibility: Array.from({ length: 2200 }, (_, i) => q(i)) }));
    expect(JSON.stringify(detail).length).toBeLessThan(512 * 1024);
    await toEvent(detail, "a"); // warm up
    const runs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const e = await toEvent(detail, "a");
      runs.push(performance.now() - t0);
      // the stored text is unchanged by the speed-up: 10 questions and the "left out" marker
      expect(e.requirements?.eligibility?.endsWith("; …")).toBe(true);
      expect(e.requirements?.eligibility?.split("; ").length).toBe(11);
    }
    expect(Math.min(...runs)).toBeLessThan(ms(30));
  });
});

describe("rk47 fix: questions past the eleventh are never cut (deterministic)", () => {
  it("2,200 long questions: at most 11 are segmented, and the stored text is the same as for the first 11 alone", async () => {
    const { toEvent } = await import("../src/collectors/superteam");
    const qs = Array.from({ length: 2200 }, (_, i) => ({ question: "q".repeat(200) + (i % 10) }));
    const proto = Intl.Segmenter.prototype as unknown as { segment: (s: string) => unknown };
    const orig = proto.segment;
    let n = 0;
    proto.segment = function (this: Intl.Segmenter, s: string) { n++; return orig.call(this, s); };
    try {
      const all = await toEvent({ slug: "s", title: "T", status: "OPEN", eligibility: qs }, "s");
      const counted = n;
      const first = await toEvent({ slug: "s", title: "T", status: "OPEN", eligibility: qs.slice(0, 11) }, "s");
      expect(counted).toBeLessThanOrEqual(12);
      expect(all.evidence).toEqual(first.evidence);
    } finally {
      proto.segment = orig;
    }
  });
  it("blank, non-string and optional-mark-only questions before the real ones take no place (control)", async () => {
    const { toEvent } = await import("../src/collectors/superteam");
    const e = await toEvent({ slug: "s", title: "T", status: "OPEN", eligibility: [{ question: "  " }, { question: 5 }, {}, ...Array.from({ length: 12 }, (_, i) => ({ question: `Q${i}` }))] }, "s");
    expect(String((e.requirements as { eligibility?: string } | undefined)?.eligibility ?? JSON.stringify(e))).toContain("Q0; Q1; Q2; Q3; Q4; Q5; Q6; Q7; Q8; Q9; …");
  });
});
