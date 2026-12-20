import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r2: "A stored row that cannot be read is left out and never takes a readable row's place."
// JSON that parses but is not an object (null, a list, a string) cannot be read as an event: the app's parseBrief
// drops it, so such rows must not use up places in the cap of ten either.
describe("GET /discover: stored rows whose JSON is valid but not an object", () => {
  const H = 3_600_000;
  const at = (hours: number) => new Date(Date.now() + hours * H).toISOString();
  const insert = (raw: ReturnType<typeof makeD1>["raw"], id: string, hours: number, subject: string, evidence: string) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, "opportunity", at(-1), subject, evidence, at(hours), at(-1));
  const good = (raw: ReturnType<typeof makeD1>["raw"], id: string, hours: number) =>
    insert(raw, id, hours, "{}", JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" }));
  const get = async (db: D1Database) =>
    (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as { opportunities: { id: string }[] };

  it.each([
    ["evidence null", "{}", "null"],
    ["evidence a list", "{}", "[]"],
    ["evidence a string", "{}", '"x"'],
    ["subject null", "null", JSON.stringify({ source: "superteam", title: "A listing" })],
    ["subject a list", "[]", JSON.stringify({ source: "superteam", title: "A listing" })],
  ])("ten rows with %s and the soonest deadlines do not push out the good rows behind them", async (_n, subject, evidence) => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) insert(raw, `bad_${i}`, 1 + i, subject, evidence);
    for (let i = 0; i < 3; i++) good(raw, `good_${i}`, 20 + i);
    const d = await get(db);
    expect(d.opportunities.map((e) => e.id)).toEqual(["good_0", "good_1", "good_2"]);
  });
});
