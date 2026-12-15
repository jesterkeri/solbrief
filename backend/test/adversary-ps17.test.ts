import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));

// Workers Free gives a run 10 ms CPU (spec 6). rank() builds the phone's skill set again inside score() for
// every listing: with 25 phones holding 30 skills and 300 open listings (Superteam listings with no deadline
// stay open), that is 25 x 300 x 30 = 225,000 folds per run, measured warm at about 17 ms in rank() alone
// (about 7 ms with 3 skills). Folds (String.prototype.toLowerCase calls) are the deterministic proxy: the same
// listings and the same matches, a phone with 30 skills instead of 3, must cost about the same per listing.
describe("adversary ps17: CPU of a run grows with phones x listings x profile skills", () => {
  async function folds(skillCount: number): Promise<number> {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const ins = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`);
    const LISTINGS = 300, PHONES = 25;
    for (let i = 0; i < LISTINGS; i++)
      ins.run(`op_${i}`, "opportunity", NOW.toISOString(), JSON.stringify({ listingSlug: "s" + i }), JSON.stringify({ source: "superteam", title: "T" + i }),
        null, JSON.stringify({ skills: ["skill0", "skill1", "skill2"] }), NOW.toISOString());
    const skills = Array.from({ length: skillCount }, (_, i) => "skill" + i);
    for (let i = 0; i < PHONES; i++)
      await register(env, { token: `ExponentPushToken[phone${String(i).padStart(6, "0")}]`, profile: { followedTokens: [], followedPools: [], holdings: {}, skills, declaredPackages: {} } }, new Date(NOW.getTime() - 1000));
    const f = (async (_u: string, init: RequestInit) => ok(JSON.parse(init.body as string))) as unknown as typeof fetch;
    const orig = String.prototype.toLowerCase;
    let n = 0;
    String.prototype.toLowerCase = function (this: string) { n++; return orig.call(this); };
    try {
      expect(await sendPushes(env, NOW, f)).toBe(PHONES);
    } finally {
      String.prototype.toLowerCase = orig;
    }
    return n;
  }

  it("a phone with 30 skills costs about the same per listing as one with 3 (same matches)", async () => {
    const few = await folds(3);
    const many = await folds(30);
    // Once per phone is fine (25 x 27 = 675 extra folds); once per phone and listing is 25 x 300 x 27 = 202,500.
    expect(many - few).toBeLessThanOrEqual(5_000);
  });
});
