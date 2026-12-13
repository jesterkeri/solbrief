import { describe, expect, it } from "vitest";
import { register } from "../src/devices";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = new Date("2026-12-13T12:05:00Z");
const ok = (msgs: unknown[]) => new Response(JSON.stringify({ data: msgs.map((_, i) => ({ status: "ok", id: `t${i}` })) }));

// Workers Free gives a run 10 ms CPU (spec 6). couldPush() folds every followed token of the phone again for
// every market event (low(t) inside p.followedTokens.some), so a phone following 20 tokens costs 20 folds per
// event, per phone: 25 phones x 300 events x 20 tokens = 150,000 folds a run. Folds (String.prototype.toLowerCase
// calls) are the deterministic proxy, as in adversary ps17: same events, same matches, only more followed tokens.
describe("adversary ps18: CPU of a run grows with phones x market events x followed tokens", () => {
  async function folds(tokenCount: number): Promise<number> {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    const ins = raw.prepare(`INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)`);
    const EVENTS = 300, PHONES = 25;
    for (let i = 0; i < EVENTS; i++)
      ins.run(`pm_${i}`, "price_move", NOW.toISOString(), JSON.stringify({ token: "JUP" }), JSON.stringify({ source: "coingecko", pctMove: 1 }), null, null, NOW.toISOString());
    // The matching token is last, so the same single match is found after scanning the others.
    const followedTokens = [...Array.from({ length: tokenCount - 1 }, (_, i) => "FILL" + i), "JUP"];
    for (let i = 0; i < PHONES; i++)
      await register(env, { token: `ExponentPushToken[phone${String(i).padStart(6, "0")}]`, profile: { followedTokens, followedPools: [], holdings: {}, skills: [], declaredPackages: {} } }, new Date(NOW.getTime() - 1000));
    const f = (async (_u: string, init: RequestInit) => ok(JSON.parse(init.body as string))) as unknown as typeof fetch;
    const orig = String.prototype.toLowerCase;
    let n = 0;
    String.prototype.toLowerCase = function (this: string) { n++; return orig.call(this); };
    try {
      await sendPushes(env, NOW, f);
    } finally {
      String.prototype.toLowerCase = orig;
    }
    return n;
  }

  it("a phone following 20 tokens costs about the same per event as one following 1 (same matches)", async () => {
    const few = await folds(1);
    const many = await folds(20);
    // Once per phone is fine (25 x 19 = 475 extra folds); once per phone and event is 25 x 300 x 19 = 142,500.
    expect(many - few).toBeLessThanOrEqual(5_000);
  });
});
