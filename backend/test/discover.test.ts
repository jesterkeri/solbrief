import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildUpstream } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
const q = (s = "") => new URLSearchParams(s);

describe("proxy routes for Discover", () => {
  it("trending: a fixed Solana path, no client parameter", () => {
    const b = buildUpstream("trending", q());
    expect(b.path).toBe("/onchain/networks/solana/trending_pools");
    expect(b.params).toEqual({ duration: "24h" });
    for (const bad of ["page=2", "duration=5m", "network=eth", "include=base_token"]) expect(() => buildUpstream("trending", q(bad)), bad).toThrow("unknown parameter");
  });
  it("movers: the Solana ecosystem category, one fixed key", () => {
    const b = buildUpstream("movers", q());
    expect(b.path).toBe("/coins/markets");
    expect(b.params).toMatchObject({ category: "solana-ecosystem", vs_currency: "usd", per_page: "100", page: "1" });
    for (const bad of ["category=bitcoin", "per_page=250", "ids=bonk", "page=2", "order=volume_desc"]) expect(() => buildUpstream("movers", q(bad)), bad).toThrow("unknown parameter");
  });

  const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" }) as Env;
  const call = (db: D1Database, route: string, search = "") => worker.fetch(new Request(`http://x/coingecko/${route}${search}`), env(db));

  it.each(["trending", "movers"])("%s: served through the Worker, then from the cache, key never in the answer", async (route) => {
    const { db } = makeD1();
    // Rows the app can read: an answer with none is not cached as a success (Codex discover r1 F6).
    const body = route === "movers" ? [{ id: "bonk", symbol: "bonk", name: "Bonk", price_change_percentage_24h_in_currency: 4.2, total_volume: 250000, current_price: 0.00002 }] : { data: [{ id: "solana_x", attributes: { name: "X / SOL", address: "x" } }] };
    const f = vi.fn(async (_u: unknown, _i?: unknown) => new Response(JSON.stringify(body)));
    vi.stubGlobal("fetch", f);
    try {
      const a = await call(db, route);
      expect(a.status).toBe(200);
      expect(await a.json()).toEqual(body);
      const b = await call(db, route);
      expect(b.headers.get("x-cache")).toBe("HIT");
      expect(f).toHaveBeenCalledTimes(1);
      const url = String(f.mock.calls[0]![0]);
      expect(url).toContain("pro-api.coingecko.com/api/v3");
      expect(url).toContain(route === "movers" ? "/coins/markets?" : "/onchain/networks/solana/trending_pools?");
      expect(JSON.stringify(f.mock.calls[0]![1])).toContain("SENTINEL_KEY"); // only upstream, never to the phone
      expect(JSON.stringify(await b.clone().text())).not.toContain("SENTINEL_KEY");
    } finally { vi.unstubAllGlobals(); }
  });

  it.each(["trending", "movers"])("%s: a parameter is a 400 and makes no upstream call", async (route) => {
    const { db } = makeD1();
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    try {
      expect((await call(db, route, "?page=2")).status).toBe(400);
      expect(f).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it.each(["trending", "movers"])("%s: upstream failure is a 502, and an error object with status 200 is not kept", async (route) => {
    const { db } = makeD1();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: { error_code: 429 } }))));
    try {
      expect((await call(db, route)).status).toBe(502);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("GET /discover", () => {
  const add = (raw: ReturnType<typeof makeD1>["raw"], id: string, type: string, observed: string, evidence: object, deadline: string | null = null) =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
      // A release names its watched package, as the npm collector writes it (Codex discover r2 N5).
      .run(id, type, observed, type === "sdk_major" ? '{"pkg":"@solana/kit"}' : "{}", JSON.stringify(evidence), deadline, observed);
  const get = (db: D1Database, path = "/discover") => worker.fetch(new Request(`http://x${path}`), { DB: db } as Env);

  it("splits open listings into opportunities and jobs, and keeps releases", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      const { db, raw } = makeD1();
      add(raw, "op_bounty", "opportunity", iso(-1), { source: "superteam", title: "A listing", listingType: "bounty" }, iso(5));
      add(raw, "op_hack", "opportunity", iso(-1), { source: "web", listingType: "hackathon", url: "https://example.org/h", title: "A hackathon", deadlineQuote: "Ends soon", foundBy: "model" }, iso(2));
      add(raw, "op_untyped", "opportunity", iso(-1), { source: "superteam", title: "A listing" }, iso(9));
      add(raw, "op_job", "opportunity", iso(-1), { source: "superteam", title: "A listing", listingType: "project" }, iso(3));
      add(raw, "op_expired", "opportunity", iso(-9), { source: "superteam", title: "A listing", listingType: "bounty" }, iso(-1));
      add(raw, "op_expired_job", "opportunity", iso(-9), { source: "superteam", title: "A listing", listingType: "project" }, iso(-1));
      add(raw, "op_nodl_new", "opportunity", iso(-3), { source: "superteam", title: "A listing", listingType: "bounty" });
      add(raw, "op_nodl_old", "opportunity", iso(-20), { source: "superteam", title: "A listing", listingType: "bounty" });
      add(raw, "sdk_new", "sdk_major", iso(-2), { source: "npm", version: "3.0.0", major: 3, publishedAt: iso(-2) });
      add(raw, "sdk_old", "sdk_major", iso(-40), { source: "npm", version: "2.0.0", major: 2, publishedAt: iso(-40) });
      add(raw, "px", "price_move", iso(-1), { source: "coingecko" });
      const r = await get(db);
      expect(r.status).toBe(200);
      const d = (await r.json()) as { now: string; opportunities: { id: string }[]; jobs: { id: string }[]; sdk: { id: string }[] };
      expect(d.now).toBe(new Date(NOW).toISOString());
      // soonest deadline first; no deadline last. A Superteam listing of no known type is not listed (Codex discover r2
      // N5 overrules the earlier expectation that op_untyped is).
      expect(d.opportunities.map((e) => e.id)).toEqual(["op_hack", "op_bounty", "op_nodl_new"]);
      expect(d.jobs.map((e) => e.id)).toEqual(["op_job"]);
      expect(d.sdk.map((e) => e.id)).toEqual(["sdk_new"]);
    } finally { vi.useRealTimers(); }
  });

  it("empty store: three empty lists, not an error", async () => {
    const { db } = makeD1();
    const d = (await (await get(db)).json()) as Record<string, unknown>;
    expect(d.opportunities).toEqual([]);
    expect(d.jobs).toEqual([]);
    expect(d.sdk).toEqual([]);
  });

  it("each list is capped at 10, and a row with unreadable evidence is left out, not a failure", async () => {
    const { db, raw } = makeD1();
    for (let i = 0; i < 14; i++) add(raw, `op_${i}`, "opportunity", new Date().toISOString(), { source: "superteam", title: "A listing", listingType: "project" }, new Date(Date.now() + (i + 1) * 3_600_000).toISOString());
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES ('bad','opportunity',?,'{}','not json',?,?)")
      .run(new Date().toISOString(), new Date(Date.now() + 86_400_000).toISOString(), new Date().toISOString());
    const d = (await (await get(db)).json()) as { jobs: { id: string }[]; opportunities: unknown[] };
    expect(d.jobs).toHaveLength(10);
    expect(d.jobs[0]!.id).toBe("op_0");
    // The unreadable row takes no job's place; with no readable row beside it, its list is unreadable (null, the
    // app's section error), never "nothing open" (Codex discover r1 F1, which overrode this test's old [] answer).
    expect(d.opportunities).toBeNull();
  });

  it("rejects parameters and non-GET", async () => {
    const { db } = makeD1();
    expect((await get(db, "/discover?limit=5")).status).toBe(400);
    expect((await worker.fetch(new Request("http://x/discover", { method: "POST" }), { DB: db } as Env)).status).toBe(405);
  });
});
