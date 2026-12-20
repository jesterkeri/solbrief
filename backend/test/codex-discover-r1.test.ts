import { describe, expect, it, vi } from "vitest";
import { parseLatest } from "../src/collectors/npm";
import worker from "../src/index";
import { insertEvents } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Regression tests for Codex's Discover review, round 1 (findings F1 to F6, backend side).
const NOW = Date.parse("2026-12-18T12:00:00Z");
const DAY = 86_400_000;
const iso = (days: number) => new Date(NOW + days * DAY).toISOString();
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null; sdk: { id: string }[] | null };
const ids = (l: { id: string }[] | null) => (l ? l.map((e) => e.id) : null);

function add(raw: ReturnType<typeof makeD1>["raw"], id: unknown, type: string, observed: string, evidence: string, deadline: string | null, created = observed) {
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id as string, type, observed, "{}", evidence, deadline, created);
}
const bounty = JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" });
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

describe("Codex discover r1", () => {
  it("F1: a list whose only rows are unreadable is null (the app's section error), not an empty list", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "corrupt", "opportunity", iso(-1), "{not json", iso(3));
    const d = await get(db);
    expect(d.opportunities).toBeNull();
    expect(d.sdk).toEqual([]);
  }));

  it("F2: a major noticed after its release is not listed as recent; one with its own release time is", () => at(async () => {
    const { db } = makeD1();
    const now = new Date(NOW);
    // Last saw 11.x, now 12.1.0, which npm says was published 60 days ago: the major's release time is unknown.
    const late = parseLatest("@solana/kit", { version: "12.1.0" }, now, iso(-60));
    // An X.0.0 whose publish date npm did not give: observed_at is when it was noticed.
    const undated = parseLatest("@coral-xyz/anchor", { version: "2.0.0" }, now);
    // An X.0.0 with npm's publish date: observed_at is its release time.
    const exact = parseLatest("@solana/web3.js", { version: "3.0.0" }, now, iso(-3));
    await insertEvents({ DB: db } as Env, [
      { id: "late", ...late.event }, { id: "undated", ...undated.event }, { id: "exact", ...exact.event },
    ]);
    expect(ids((await get(db)).sdk)).toEqual(["exact"]);
  }));

  it("F3: a deadline-less listing first found today is open, even when it was published 25 days ago", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "found_today", "opportunity", iso(-25), bounty, null, iso(0));
    add(raw, "found_long_ago", "opportunity", iso(-25), bounty, null, iso(-20));
    expect(ids((await get(db)).opportunities)).toEqual(["found_today"]);
  }));

  it("F4: one list's read failing leaves the other two, and the answer is still a 200", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "op", "opportunity", iso(-1), bounty, iso(3));
    const broken = {
      prepare: (sql: string) => db.prepare(sql.includes("sdk_major") ? "SELECT * FROM no_such_table" : sql),
      batch: (list: D1PreparedStatement[]) => db.batch(list),
    } as unknown as D1Database;
    const d = await get(broken);
    expect(ids(d.opportunities)).toEqual(["op"]);
    expect(d.jobs).toEqual([]);
    expect(d.sdk).toBeNull();
  }));

  it("F5: rows the app cannot read take no place under the cap; a listing with no or the wrong source is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) add(raw, Buffer.from(`blob${i}`), "opportunity", iso(-1), bounty, iso(1 + i / 100));
    add(raw, "good", "opportunity", iso(-1), bounty, iso(2));
    add(raw, "no_source", "opportunity", iso(-1), JSON.stringify({ listingType: "bounty" }), iso(1));
    add(raw, "web_bounty", "opportunity", iso(-1), JSON.stringify({ source: "web", listingType: "bounty", url: "https://example.org/b", title: "A bounty", deadlineQuote: "Deadline: soon", foundBy: "model" }), iso(4));
    add(raw, "web_project", "opportunity", iso(-1), JSON.stringify({ source: "web", listingType: "project" }), iso(4));
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(["good", "web_bounty"]);
    expect(d.jobs).toEqual([]);
  }));
});

describe("Codex discover r1 F6: an answer the app cannot read is not cached as a success", () => {
  const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "K" }) as Env;
  const call = (db: D1Database, route: string) => worker.fetch(new Request(`http://x/coingecko/${route}`), env(db));
  const good = {
    trending: { data: [{ id: "solana_x", attributes: { name: "X / SOL", address: "x" } }] },
    movers: [{ id: "bonk", symbol: "bonk", name: "Bonk", price_change_percentage_24h_in_currency: 4.2, total_volume: 250000 }],
  };
  const bad = {
    trending: [{ data: [{ id: "solana_x" }] }, { data: [] }],
    movers: [[{ id: "bonk" }], [], [{ id: "bonk", symbol: "bonk", name: "Bonk", price_change_percentage_24h: -150, total_volume: 1 }]],
  };
  for (const route of ["trending", "movers"] as const) {
    for (const body of bad[route]) {
      it(`${route}: ${JSON.stringify(body)} is a failure, and Try again after the failure marker reaches CoinGecko`, async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(NOW);
        const { db } = makeD1();
        let answer: unknown = body;
        const f = vi.fn(async () => new Response(JSON.stringify(answer)));
        vi.stubGlobal("fetch", f);
        try {
          expect((await call(db, route)).status).toBe(502);
          answer = good[route];
          vi.setSystemTime(NOW + 31_000);
          const r = await call(db, route);
          expect(r.status).toBe(200);
          expect(await r.json()).toEqual(good[route]);
          expect(f).toHaveBeenCalledTimes(2);
        } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
      });
    }
  }
});
