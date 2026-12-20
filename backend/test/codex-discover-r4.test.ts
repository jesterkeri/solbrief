import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Regression tests for Codex's Discover review, round 4 (findings 2 to 7 on the Worker side). Findings 1, 2, 3, 5, 7,
// 8 and 9 on the app side are in app/test/codex-discover-r4.test.tsx.
const NOW = Date.parse("2026-12-19T12:00:00Z");
const DAY = 86_400_000;
const iso = (days: number) => new Date(NOW + days * DAY).toISOString();
type Lists = {
  opportunities: { id: string }[] | null;
  jobs: { id: string }[] | null;
  sdk: { id: string }[] | null;
  partial: string[];
};
const ids = (l: { id: string }[] | null) => (l ? l.map((e) => e.id) : null);
type Raw = ReturnType<typeof makeD1>["raw"];

function add(raw: Raw, id: string, evidence: string, deadline: string | null, subject = "{}", type = "opportunity", observed = iso(-1)) {
  raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
    .run(id, type, observed, subject, evidence, deadline, observed);
}
const job = (title?: string) => JSON.stringify({ source: "superteam", listingType: "project", ...(title ? { title } : {}) });
const web = (url: string) =>
  JSON.stringify({ source: "web", listingType: "hackathon", url, title: "A hackathon", deadlineQuote: "Submissions close 1 Jan", foundBy: "model" });
const release = (version: string, major: unknown, publishedAt: string) =>
  JSON.stringify({ source: "npm", url: "https://www.npmjs.com/package/@solana/kit", version, major, publishedAt });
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

describe("Codex discover r4, the stored lists", () => {
  it("2: a list that leaves out a row of its own it cannot read says it is partial; a whole list does not", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "job_ok", job("A job"), iso(3));
    add(raw, "job_untitled", job(), iso(2));
    add(raw, "web_ok", web("https://example.org/h"), iso(4));
    const d = await get(db);
    expect(ids(d.jobs)).toEqual(["job_ok"]);
    expect(d.partial).toEqual(["jobs"]);
  }));

  it("3: a web find whose https link has no host is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    for (const [i, url] of ["https://?", "https:///path", "https://#x"].entries()) add(raw, `web_bad_${i}`, web(url), iso(1));
    add(raw, "web_ok", web("https://example.org/h"), iso(4));
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(["web_ok"]);
    expect(d.partial).toEqual(["opportunities"]);
  }));

  it("4: a list of only dated releases whose versions cannot be read is an error, not empty", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "sdk_broken", release("12.broken", 12, iso(-2)), null, KIT, "sdk_major");
    expect((await get(db)).sdk).toBeNull();
  }));

  it("4: a release without npm's date still does not count against the list", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "sdk_undated", JSON.stringify({ source: "npm", version: "12.broken", major: 12 }), null, KIT, "sdk_major");
    const d = await get(db);
    expect(d.sdk).toEqual([]);
    expect(d.partial).toEqual([]);
  }));

  it("5: a version with a NUL inside, or a major given as true, is not listed", () => at(async () => {
    const { db, raw } = makeD1();
    add(raw, "sdk_nul", release("12.1.0\u0000broken", 12, iso(-2)), null, KIT, "sdk_major");
    add(raw, "sdk_bool", release("1.2.3", true, iso(-2)), null, KIT, "sdk_major");
    add(raw, "sdk_good", release("12.1.0", 12, iso(-3)), null, KIT, "sdk_major");
    const d = await get(db);
    expect(ids(d.sdk)).toEqual(["sdk_good"]);
    expect(d.partial).toEqual(["sdk"]);
  }));
});

describe("Codex discover r4, the Superteam collector", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("6: a detail with no title is not stored, so a later run stores the listing once its title comes back", async () => {
    const { db, raw } = makeD1();
    let title: string | undefined;
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live")
        return new Response(JSON.stringify(url.searchParams.getAll("excludeIds[]").includes("x1")
          ? []
          : [{ id: "x1", slug: "job-one", status: "OPEN", type: "project", deadline: iso(5) }]));
      if (u.includes("/details/job-one"))
        return new Response(JSON.stringify({ slug: "job-one", status: "OPEN", type: "project", deadline: iso(5), ...(title ? { title } : {}) }));
      return new Response("[]");
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await collectSuperteam({ DB: db } as Env).catch(() => undefined);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM events").get()).toEqual({ n: 0 });

    title = "A job";
    vi.setSystemTime(NOW + 4 * 3_600_000);
    await collectSuperteam({ DB: db } as Env);
    const d = await get(db);
    expect(d.jobs?.length).toBe(1);
    expect(d.partial).toEqual([]);
  });
});

describe("Codex discover r4, the movers proxy", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("7: an answer whose only coin has a negative volume too small for a number is not readable", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response('[{"id":"solana","symbol":"sol","name":"Solana","current_price":180,"price_change_percentage_24h":5,"total_volume":-1e-400}]')));
    const { db } = makeD1();
    const res = await worker.fetch(new Request("http://x/coingecko/movers"), { DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" } as Env);
    expect(res.status).toBe(502);
  });
});
