import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r1: "One unreadable stored row is left out rather than failing the tab." A bad row must only
// cost itself, so with more than ten good rows stored the tab still lists ten of them, and ten bad rows with soon
// deadlines must not empty a list that has good rows behind them.
describe("GET /discover: unreadable rows cost only themselves", () => {
  const H = 3_600_000;
  const at = (hours: number) => new Date(Date.now() + hours * H).toISOString();
  const good = (raw: ReturnType<typeof makeD1>["raw"], id: string, hours: number) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, "opportunity", at(-1), "{}", JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" }), at(hours), at(-1));
  const bad = (raw: ReturnType<typeof makeD1>["raw"], id: string, hours: number) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, "opportunity", at(-1), "not json", JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" }), at(hours), at(-1));
  const get = async (db: D1Database) =>
    (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as { opportunities: { id: string }[] };

  it("one unreadable row with the soonest deadline does not shrink a full list below ten", async () => {
    const { db, raw } = makeD1();
    bad(raw, "bad", 1);
    for (let i = 0; i < 12; i++) good(raw, `good_${i}`, 2 + i);
    const d = await get(db);
    expect(d.opportunities.map((e) => e.id)).toEqual(Array.from({ length: 10 }, (_, i) => `good_${i}`));
  });

  it("ten unreadable rows with the soonest deadlines do not hide the good rows behind them", async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) bad(raw, `bad_${i}`, 1 + i);
    for (let i = 0; i < 3; i++) good(raw, `good_${i}`, 20 + i);
    const d = await get(db);
    expect(d.opportunities.map((e) => e.id)).toEqual(["good_0", "good_1", "good_2"]);
  });
});
