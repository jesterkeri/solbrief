import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Regression tests for Codex's Discover review, round 5 (findings 1 and 4 on the Worker side). The app side is in
// app/test/codex-discover-r5.test.tsx.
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
const web = (url: string) =>
  JSON.stringify({ source: "web", listingType: "hackathon", url, title: "A hackathon", deadlineQuote: "Submissions close 1 Jan", foundBy: "model" });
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

describe("Codex discover r5, the Worker", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("1: ten web finds whose links have an authority no browser opens do not take the slots of a readable one", () => at(async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 10; i++) add(raw, `web_bad_${i}`, web(`https://example.invalid:bogus/path${i}`), iso(1));
    add(raw, "web_ok", web("https://example.org:8443/h"), iso(4));
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(["web_ok"]);
  }));

  it("1: every malformed authority is refused and every ordinary one kept", () => at(async () => {
    const { db, raw } = makeD1();
    const bad = ["https://a:0/", "https://a:65536/", "https://a:/", "https://a:1:2/", "https://.a/", "https://a./", "https://a..b/",
      "https://-a.b/", "https://a-.b/", "https://u@a.b/", "https://a b/", "https://a\\b/", "HTTPS://a.b/", "https://[::1]/"];
    bad.forEach((u, i) => add(raw, `web_bad_${i}`, web(u), iso(1)));
    const good = ["https://a.b", "https://a.b/", "https://a-b.c:443/x?y#z", "https://A1.b?q", "https://x.y#f"];
    good.forEach((u, i) => add(raw, `web_ok_${i}`, web(u), iso(2 + i)));
    const d = await get(db);
    expect(ids(d.opportunities)).toEqual(good.map((_, i) => `web_ok_${i}`));
  }));

  it("4: a detail that names no kind is not stored, so a later run stores it with its kind", async () => {
    const { db, raw } = makeD1();
    let type: string | undefined;
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live")
        return new Response(JSON.stringify(url.searchParams.getAll("excludeIds[]").includes("x1")
          ? []
          : [{ id: "x1", slug: "job-one", status: "OPEN", type: "project", deadline: iso(5) }]));
      if (u.includes("/details/job-one"))
        return new Response(JSON.stringify({ slug: "job-one", status: "OPEN", title: "A job", deadline: iso(5), ...(type ? { type } : {}) }));
      return new Response("[]");
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await collectSuperteam({ DB: db } as Env).catch(() => undefined);
    expect(raw.prepare("SELECT COUNT(*) AS n FROM events").get()).toEqual({ n: 0 });

    type = "project";
    vi.setSystemTime(NOW + 4 * 3_600_000);
    await collectSuperteam({ DB: db } as Env);
    const d = await get(db);
    expect(d.jobs?.length).toBe(1);
  });
});
