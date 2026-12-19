import { describe, expect, it } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r3: "A stored row that cannot be read is left out and never takes a readable row's place."
// SQLite's JSON functions accept more than JSON.parse does (JSON5 forms, raw control characters). A row whose
// text SQLite calls valid but rowToEvent cannot parse passes the SQL guard, takes one of the ten places, and is
// dropped only afterwards by the backstop, so it pushes a good row out of the list.
describe("GET /discover: text that SQLite reads as JSON but JSON.parse does not", () => {
  const H = 3_600_000;
  const at = (hours: number) => new Date(Date.now() + hours * H).toISOString();
  const GOOD = JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" });
  const insert = (raw: ReturnType<typeof makeD1>["raw"], id: string, hours: number, subject: string, evidence: string, requirements: string | null = null) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, requirements, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, "opportunity", at(-1), subject, evidence, at(hours), requirements, at(-1));
  const get = async (db: D1Database) =>
    (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as { opportunities: { id: string }[] };

  const cases: [string, string, string, string | null][] = [
    ["raw tab inside a string", "{}", '{"source":"superteam","title":"a\tb"}', null],
    ["raw newline inside a string", "{}", '{"source":"superteam","title":"a\nb"}', null],
    ["trailing comma", "{}", '{"source":"superteam",}', null],
    ["unquoted key", "{}", "{source:'superteam'}", null],
    ["single-quoted string", "{}", "{\"source\":'superteam'}", null],
    ["leading zero", "{}", '{"source":"superteam","n":01}', null],
    ["hex number", "{}", '{"source":"superteam","n":0x10}', null],
    ["NaN", "{}", '{"source":"superteam","n":NaN}', null],
    ["Infinity", "{}", '{"source":"superteam","n":Infinity}', null],
    ["comment", "{}", '{/*x*/"source":"superteam"}', null],
    ["\\x escape", "{}", '{"source":"superteam","t":"\\x41"}', null],
    ["subject with a trailing comma", '{"token":"A",}', GOOD, null],
    ["requirements with a trailing comma", "{}", GOOD, '{"skills":["a"],}'],
  ];

  it.each(cases)("ten rows with %s do not push out the good rows behind them", async (_n, subject, evidence, requirements) => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) insert(raw, `bad_${i}`, 1 + i, subject, evidence, requirements);
    for (let i = 0; i < 3; i++) insert(raw, `good_${i}`, 20 + i, "{}", GOOD);
    const d = await get(db);
    expect(d.opportunities.map((e) => e.id)).toEqual(["good_0", "good_1", "good_2"]);
  });
});
