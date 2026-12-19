import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary discover r20: the edges of "open" and "published in the last 30 days", to the millisecond, and the query
// strings /discover and the two proxy routes must refuse. Spec: Discover section of the Sol Brief brief (r20).
const NOW = Date.parse("2026-12-18T12:00:00.000Z");
const DAY = 86_400_000;
const at = (ms: number) => new Date(ms).toISOString();

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const { db, raw } = makeD1();
  const add = (id: string, type: string, observed: string, evidence: object, deadline: string | null, created: string, subject = type === "sdk_major" ? '{"pkg":"@solana/kit"}' : "{}") =>
    raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, type, observed, subject, JSON.stringify(evidence), deadline, created);
  const get = async () => (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json() as Promise<{ opportunities: { id: string }[]; jobs: { id: string }[]; sdk: { id: string }[]; partial: string[] }>;
  return { db, add, get };
}

describe("GET /discover edges", () => {
  it("a deadline one millisecond ahead is open, the clock itself is not", async () => {
    const { add, get } = setup();
    const ev = { source: "superteam", title: "T", listingType: "bounty" };
    add("op_ahead", "opportunity", at(NOW - DAY), ev, at(NOW + 1), at(NOW - DAY));
    add("op_now", "opportunity", at(NOW - DAY), ev, at(NOW), at(NOW - DAY));
    add("op_behind", "opportunity", at(NOW - DAY), ev, at(NOW - 1), at(NOW - DAY));
    const d = await get();
    expect(d.opportunities.map((e) => e.id)).toEqual(["op_ahead"]);
    expect(d.partial).toEqual([]);
  });

  it("no deadline: stored 14 days less a millisecond ago is open, exactly 14 days ago is not; observed long ago does not matter", async () => {
    const { add, get } = setup();
    const ev = { source: "superteam", title: "T", listingType: "project" };
    add("job_in", "opportunity", at(NOW - 90 * DAY), ev, null, at(NOW - 14 * DAY + 1));
    add("job_edge", "opportunity", at(NOW - 1 * DAY), ev, null, at(NOW - 14 * DAY));
    const d = await get();
    expect(d.jobs.map((e) => e.id)).toEqual(["job_in"]);
  });

  it("a release published exactly now is listed, one millisecond ahead is not, exactly 30 days ago is not", async () => {
    const { add, get } = setup();
    const ev = (p: number) => ({ source: "npm", version: "12.0.0", major: 12, publishedAt: at(p) });
    add("sdk_now", "sdk_major", at(NOW), ev(NOW), null, at(NOW));
    add("sdk_future", "sdk_major", at(NOW), ev(NOW + 1), null, at(NOW));
    add("sdk_edge", "sdk_major", at(NOW - 30 * DAY + 1), ev(NOW - 30 * DAY), null, at(NOW));
    add("sdk_in", "sdk_major", at(NOW - 29 * DAY), ev(NOW - 30 * DAY + 1), null, at(NOW));
    const d = await get();
    expect(d.sdk.map((e) => e.id)).toEqual(["sdk_now", "sdk_in"]);
  });

  it.each(["/discover?", "/discover?=", "/discover?a", "/discover?a=1", "/discover?limit=5&limit=6"])("%s", async (path) => {
    const { db } = setup();
    const r = await worker.fetch(new Request(`http://x${path}`), { DB: db } as Env);
    expect(r.status).toBe(path === "/discover?" ? 200 : 400);
  });

  it.each(["trending", "movers"])("%s: any query key, even an empty or repeated one, is a 400 with no upstream call", async (route) => {
    const { db } = setup();
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const q of ["?=", "?x", "?duration=1h", "?category=bitcoin&category=solana-ecosystem"]) {
      const r = await worker.fetch(new Request(`http://x/coingecko/${route}${q}`), { DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" } as Env);
      expect(r.status, q).toBe(400);
    }
    expect(f).not.toHaveBeenCalled();
  });
});
