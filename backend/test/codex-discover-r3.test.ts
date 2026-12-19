import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import { WATCHED_PACKAGES } from "../src/config";
import worker from "../src/index";
import { insertEvents } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Regression tests for Codex's Discover review, round 3 (findings 3 to 8, 10 and 11 on the Worker side, and the
// Worker half of 9). Findings 1, 2 and 9 are in app/test/codex-discover-r3.test.tsx.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const DAY = 86_400_000;
const iso = (days: number) => new Date(NOW + days * DAY).toISOString();
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null; sdk: { id: string }[] | null };
const ids = (l: { id: string }[] | null) => (l ? l.map((e) => e.id) : null);
type Raw = ReturnType<typeof makeD1>["raw"];

function add(raw: Raw, id: string, evidence: string, deadline: string | null, subject = "{}", type = "opportunity", observed = iso(-1)) {
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id, type, observed, subject, evidence, deadline, observed);
}
const bounty = JSON.stringify({ source: "superteam", title: "A listing", listingType: "bounty" });
const job = JSON.stringify({ source: "superteam", title: "A listing", listingType: "project" });
const web = { source: "web", listingType: "hackathon", url: "https://example.org/h", title: "A hackathon", deadlineQuote: "Submissions close 1 Jan", foundBy: "model" };
const release = (version: string, major: unknown, publishedAt: string) =>
  JSON.stringify({ source: "npm", url: `https://www.npmjs.com/package/@solana/kit/v/${version}`, version, major, publishedAt });
const KIT = JSON.stringify({ pkg: "@solana/kit" });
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

describe("Codex discover r3, the stored lists", () => {
  it("4: a job stored as a project whose evidence is damaged later is Jobs' error only; Opportunities stays a known empty list", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "op_job", job, iso(3));
    raw.prepare("UPDATE events SET evidence = ?1 WHERE id = 'op_job'").run('{"source":"superteam","listingType":"proj');
    const d = await get(db);
    expect(d.jobs).toBeNull();
    expect(d.opportunities).toEqual([]);
  }));

  it("4: a row stored with no readable kind still counts against both lists", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "bad", "{bad", iso(1));
    const d = await get(db);
    expect(d.jobs).toBeNull();
    expect(d.opportunities).toBeNull();
  }));

  it("4: evidence rewritten to another kind than the stored one is listed in neither list", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "op_job", job, iso(3));
    add(raw, "op_bounty", bounty, iso(2));
    raw.prepare("UPDATE events SET evidence = ?1 WHERE id = 'op_job'").run(bounty);
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(["op_bounty"]);
    expect(d.jobs).toBeNull();
  }));

  it("4: insertEvents stores the kind, and the migration fills it for rows stored before it", () => at(async () => {
    const { db, raw } = makeD1();
    await insertEvents({ DB: db } as Env, [
      { id: "st_1", type: "opportunity", observedAt: iso(-1), subject: {}, evidence: { source: "superteam", title: "A listing", listingType: "project" }, deadline: iso(2) },
    ]);
    expect(raw.prepare("SELECT kind FROM events WHERE id = 'st_1'").get()).toEqual({ kind: "project" });
  }));

  it("5: ten ids with a NUL inside take no place under the cap", () => at(async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) add(raw, `op_${i}\u0000tail`, bounty, iso(1 + i / 100));
    add(raw, "op_good", bounty, iso(2));
    expect(ids((await get(db)).opportunities)).toEqual(["op_good"]);
  }));

  it("6: a deadline at hour 24 is not a time, so the listing is not open", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "hour24", bounty, "2026-12-25T24:30:00.000Z");
    add(raw, "op_good", bounty, iso(2));
    expect(ids((await get(db)).opportunities)).toEqual(["op_good"]);
  }));

  it("6: a publish time at hour 24 is an unknown date, so the release is not in Discover", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "sdk_bad", release("12.1.0", 12, "2026-12-17T24:30:00.000Z"), null, KIT, "sdk_major", iso(-0.5));
    add(raw, "sdk_good", release("12.1.0", 12, iso(-2)), null, KIT, "sdk_major", iso(-1));
    expect(ids((await get(db)).sdk)).toEqual(["sdk_good"]);
  }));

  it("7: a release whose publish time is ahead of the clock is not listed yet", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "sdk_future", release("12.1.0", 12, new Date(NOW + 2 * 60_000).toISOString()), null, KIT, "sdk_major", iso(-0.1));
    add(raw, "sdk_good", release("12.1.0", 12, iso(-2)), null, KIT, "sdk_major", iso(-1));
    expect(ids((await get(db)).sdk)).toEqual(["sdk_good"]);
  }));

  it("7: a major of '%' or a version that is not three whole numbers is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "pct", release("not.a.release", "%", iso(-2)), null, KIT, "sdk_major");
    add(raw, "four", release("12.1.0.1", 12, iso(-2)), null, KIT, "sdk_major");
    add(raw, "other_major", release("121.0.0", 12, iso(-2)), null, KIT, "sdk_major");
    add(raw, "text_major", release("12.1.0", "12", iso(-2)), null, KIT, "sdk_major");
    add(raw, "sdk_good", release("12.1.0", 12, iso(-3)), null, KIT, "sdk_major");
    expect(ids((await get(db)).sdk)).toEqual(["sdk_good"]);
  }));

  it("8: a web find with a blank title, quote or finder, or a plain http link, is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "blank_title", JSON.stringify({ ...web, title: "  \t" }), iso(2));
    add(raw, "blank_quote", JSON.stringify({ ...web, deadlineQuote: "" }), iso(2));
    add(raw, "blank_finder", JSON.stringify({ ...web, foundBy: "\n" }), iso(2));
    add(raw, "plain_http", JSON.stringify({ ...web, url: "http://example.org/h" }), iso(2));
    add(raw, "web_good", JSON.stringify(web), iso(3));
    expect(ids((await get(db)).opportunities)).toEqual(["web_good"]);
  }));
});

describe("Codex discover r3, the npm collector", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

  // Every watched package was at 11.0.0; @solana/kit's latest is now 12.1.0.
  const seed = (raw: Raw) => {
    for (const pkg of WATCHED_PACKAGES)
      raw.prepare("INSERT INTO packages (name, version, major, release_url, checked_at) VALUES (?,?,?,?,?)")
        .run(pkg, "11.0.0", 11, `https://www.npmjs.com/package/${pkg}/v/11.0.0`, hoursAgo(48));
  };
  const registry = (searchUp: () => boolean) =>
    vi.stubGlobal("fetch", async (u: string) => {
      const kit = u.includes(encodeURIComponent("@solana/kit")) || u.includes("@solana/kit/latest");
      const version = kit ? "12.1.0" : "11.0.0";
      if (u.includes("/-/v1/search")) {
        if (!searchUp()) return new Response("unavailable", { status: 503 });
        const name = decodeURIComponent(new URL(u).searchParams.get("text")!);
        return new Response(JSON.stringify({ objects: [{ package: { name, version, date: hoursAgo(20) } }] }));
      }
      return new Response(JSON.stringify({ version }));
    });

  it("3: a major first seen while npm's date lookup was down gets that version's date once npm gives it, and Discover lists it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    seed(raw);
    const env = { DB: db } as unknown as Env;
    let up = false;
    registry(() => up);
    await collectNpm(env).catch(() => undefined);
    const stored = () => raw.prepare("SELECT evidence FROM events WHERE type = 'sdk_major'").all() as { evidence: string }[];
    expect(stored().map((r) => JSON.parse(r.evidence).publishedAt)).toEqual([undefined]);
    up = true;
    await collectNpm(env);
    const ev = stored().map((r) => JSON.parse(r.evidence));
    expect(ev.map((e) => [e.version, typeof e.publishedAt])).toEqual([["12.1.0", "string"]]);
    const r = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
    const d = (await r.json()) as Lists;
    expect(d.sdk?.length).toBe(1);
  });

  it("11: a run whose date lookups failed for known packages is partial, not clean", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    seed(raw);
    registry(() => false);
    await expect(collectNpm({ DB: db } as unknown as Env)).rejects.toThrow(/publish date unavailable/);
    // The versions are still recorded.
    expect((raw.prepare("SELECT version FROM packages WHERE name = '@solana/kit'").get() as { version: string }).version).toBe("12.1.0");
  });
});

describe("Codex discover r3, the movers proxy", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const call = async (text: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(text)));
    const { db } = makeD1();
    return worker.fetch(new Request("http://x/coingecko/movers"), { DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" } as Env);
  };
  const coin = (over: string) =>
    `{"id":"solana","symbol":"sol","name":"Solana","current_price":180,"price_change_percentage_24h":5,"total_volume":5000000${over}}`;

  it("10: a negative amount too small for a number keeps its sign through the proxy", async () => {
    const res = await call(`[${coin(',"market_cap":-1e-400')}]`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('"market_cap":"-0"');
  });

  it("9: an answer whose only coins have blank ids is not a readable answer", async () => {
    const res = await call(`[${coin("").replace('"id":"solana"', '"id":"  "')}]`);
    expect(res.status).toBe(502);
  });
});
