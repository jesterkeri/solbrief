import { describe, expect, it, vi } from "vitest";
import { parseLatest } from "../src/collectors/npm";
import worker from "../src/index";
import { insertEvents } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Regression tests for Codex's Discover review, round 2 (new findings N1, N3, N4 and N5, backend side). N2 is
// adversary-discover-r9-readable-trending.test.ts.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const DAY = 86_400_000;
const iso = (days: number) => new Date(NOW + days * DAY).toISOString();
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null; sdk: { id: string }[] | null };
const ids = (l: { id: string }[] | null) => (l ? l.map((e) => e.id) : null);

function add(raw: ReturnType<typeof makeD1>["raw"], id: string, evidence: string, deadline: string | null, subject = "{}", type = "opportunity") {
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id, type, iso(-1), subject, evidence, deadline, iso(-1));
}
const bounty = JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" });
const job = JSON.stringify({ source: "superteam", title: "A listing", listingType: "project" });
const web = { source: "web", listingType: "bounty", url: "https://example.org/b", title: "A bounty", deadlineQuote: "Deadline: soon", foundBy: "model" };
const get = async (db: D1Database) => {
  const r = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
  expect(r.status).toBe(200);
  return (await r.json()) as Lists;
};
const at = async <T,>(fn: () => Promise<T>) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try { return await fn(); } finally { vi.useRealTimers(); }
};

describe("Codex discover r2", () => {
  it("N1: the only open job with damaged evidence is an error in Jobs, never 'no projects'", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "op_job", job, iso(3));
    raw.prepare("UPDATE events SET evidence = ?1 WHERE id = 'op_job'").run('{"source":"superteam","listingType":"proj');
    const d = await get(db);
    expect(d.jobs).toBeNull();
    // It was stored as a project (the kind column), so the damage is Jobs' alone: Opportunities is a known empty list
    // (Codex discover r3, finding 4, overrules "it may as well be a bounty"). A row with no stored kind still counts
    // against both (codex-discover-r3.test.ts).
    expect(d.opportunities).toEqual([]);
  }));

  it("N1: a damaged row does not blank a list that has readable rows", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "op_bounty", bounty, iso(2));
    add(raw, "op_job", job, iso(3));
    add(raw, "bad", "{bad", iso(1));
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(["op_bounty"]);
    expect(ids(d.jobs)).toEqual(["op_job"]);
  }));

  it("N3: ten rows whose ids the event page refuses take no place under the cap", () => at(async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) add(raw, `invalid.${i}`, bounty, iso(1 + i / 100));
    add(raw, "op_good", bounty, iso(2));
    expect(ids((await get(db)).opportunities)).toEqual(["op_good"]);
  }));

  it("N3: evidence with two `source` members has no single meaning, so it is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "two_sources", '{"source":"superteam","listingType":"project","source":"web"}', iso(1));
    add(raw, "op_job", job, iso(2));
    expect(ids((await get(db)).jobs)).toEqual(["op_job"]);
  }));

  it("N4: a deadline that is not a real time is not open", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "fuzzy", bounty, "tomorrow-ish");
    add(raw, "op_good", bounty, iso(2));
    expect(ids((await get(db)).opportunities)).toEqual(["op_good"]);
  }));

  it("N5: a Superteam listing of no known type, and a web find without its verification, are not listed", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "untyped", JSON.stringify({ source: "superteam", title: "A listing" }), iso(1));
    add(raw, "bare_web", JSON.stringify({ source: "web", listingType: "bounty" }), iso(1));
    add(raw, "web_no_deadline", JSON.stringify(web), null);
    add(raw, "web_ok", JSON.stringify(web), iso(2));
    expect(ids((await get(db)).opportunities)).toEqual(["web_ok"]);
  }));

  it("N5: a release of a package we do not watch is not listed", () => at(async () => {
    const { db } = makeD1();
    const now = new Date(NOW);
    await insertEvents({ DB: db } as Env, [
      { id: "unwatched", ...parseLatest("left-pad", { version: "2.0.0" }, now, iso(-1)).event },
      { id: "kit", ...parseLatest("@solana/kit", { version: "12.0.0" }, now, iso(-2)).event },
    ]);
    expect(ids((await get(db)).sdk)).toEqual(["kit"]);
  }));
  it("N7: a trending answer whose only pool names two different addresses is a failed read, not a cached success", () => at(async () => {
    const { db } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "solana_B", attributes: { name: "A / SOL", address: "A" } }] })));
    vi.stubGlobal("fetch", f);
    try {
      const r = await worker.fetch(new Request("http://x/coingecko/trending"), { DB: db, COINGECKO_API_KEY: "k" } as Env);
      expect(r.status).toBe(502);
    } finally { vi.unstubAllGlobals(); }
  }));
});
