import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));

// Workers Free gives a run 10 ms CPU (spec 6). Grapheme segmentation of every scored event's eligibility
// text (ranker cut()) is the dominant cost: measured warm, 25 phones x 30 open listings with 200-char
// eligibility = 48 ms in rank() alone. Segmenter calls are counted as a deterministic CPU proxy.
describe("adversary ps16: CPU of a run with a realistic number of open listings", () => {
  it("25 phones matching 30 open listings with eligibility text segment text about once per phone, not once per phone and listing", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const ins = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`);
    const LISTINGS = 30, PHONES = 25;
    for (let i = 0; i < LISTINGS; i++)
      ins.run(`op_${i}`, "opportunity", NOW.toISOString(), JSON.stringify({ listingSlug: "s" + i }), JSON.stringify({ source: "superteam", title: "T" + i }),
        new Date(NOW.getTime() + (2 + i) * 3600_000).toISOString(), JSON.stringify({ skills: ["Rust"], eligibility: "Open to applicants who live in Nigeria or Kenya. ".repeat(5) }), NOW.toISOString());
    for (let i = 0; i < PHONES; i++)
      await register(env, { token: `ExponentPushToken[phone${String(i).padStart(6, "0")}]`, profile: { followedTokens: [], followedPools: [], holdings: {}, skills: ["rust"], declaredPackages: {} } }, new Date(NOW.getTime() - 1000));
    const f = (async (_u: string, init: RequestInit) => ok(JSON.parse(init.body as string))) as unknown as typeof fetch;
    const orig = Intl.Segmenter.prototype.segment;
    let calls = 0;
    Intl.Segmenter.prototype.segment = function (this: Intl.Segmenter, s: string) { calls++; return orig.call(this, s); };
    try {
      expect(await sendPushes(env, NOW, f)).toBe(PHONES);
    } finally {
      Intl.Segmenter.prototype.segment = orig;
    }
    // Once per phone for the push's own text, plus at most once per listing if cached: far below phones x listings (750).
    expect(calls).toBeLessThanOrEqual(2 * (PHONES + LISTINGS));
  });
});
