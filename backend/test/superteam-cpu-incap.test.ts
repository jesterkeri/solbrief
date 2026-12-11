import { afterEach, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";

// Replaces the evidence adversary r19's CPU test was meant to give (Codex backend r9 found its first
// body was over the list cap, so it measured an early failure). Every body here is inside its own cap
// and the run budget is spent on real work: list pages up to 118 KB, details near 60 KB, all OPEN and
// unexpired. Constructed data; stubbed fetch and D1. Node CPU, not Cloudflare's own accounting: in
// Node, crypto.subtle.digest (one per event id) is JavaScript and about 40% of this cost (CPU profile,
// 2026-12-11); in Workers it is native.
afterEach(() => vi.unstubAllGlobals());
const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
const pad = (n: number) => "Build a Solana mobile app with clear docs and a demo video. ".repeat(Math.ceil(n / 60)).slice(0, n);

it.each([
  ["three full list pages filling the run budget (no room left for a detail)", 50, 3, 80_000, 0],
  ["one short near-cap list page, then details until the budget runs out", 40, 1, 118_000, 2],
  ["real sizes: three 42 KB list pages, then 4 KB details up to the subrequest budget (13)", 50, 3, 42_000, 13],
])("%s: under 10 ms of CPU, and the work is done", async (_name, perPage, pagesPerRun, pageBytes, detailsPerRun) => {
  let listCalls = 0, detailCalls = 0;
  const listPage = (p: number) => JSON.stringify(Array.from({ length: perPage }, (_, i) => ({
    id: `id-${p}-${i}`, slug: `listing-${p}-${i}`, status: "OPEN", deadline: later, title: `Listing ${p}-${i}`, notes: pad(Math.floor(pageBytes / perPage)),
  })));
  // Bodies are built before the clock starts, so only the collector's own work is measured.
  const lists = Array.from({ length: pagesPerRun }, (_, p) => listPage(p));
  const detailBody = (slug: string) => JSON.stringify({ slug, status: "OPEN", deadline: later, title: `T ${slug}`, type: "bounty",
    publishedAt: new Date().toISOString(), skills: [{ skills: "Frontend", subskills: ["React"] }], description: pad(pageBytes > 50_000 ? 58_000 : 4_000) });
  const details = new Map(lists.flatMap((l) => (JSON.parse(l) as { slug: string }[]).map((x) => [x.slug, detailBody(x.slug)] as const)));
  vi.stubGlobal("fetch", async (u: string) => {
    if (u.includes("/api/hackathon")) return new Response("[]");
    if (u.includes("/details/")) {
      detailCalls++;
      return new Response(details.get(u.split("/").pop()!)!);
    }
    return new Response(lists[listCalls++ % pagesPerRun]!);
  });
  let inserted = 0;
  const env = { DB: {
    prepare: (sql: string) => ({ bind: () => ({ sql, all: async () => ({ results: [] }), run: async () => ({}) }) }),
    batch: async (st: unknown[]) => { inserted += st.length; return st.map(() => ({ meta: { changes: 1 } })); },
  } } as never;
  const runs = 10;
  // One warm-up run first (not counted, not asserted): a Worker isolate serves many invocations, so
  // the steady cost is the one that repeats. The first cold run in Node costs about twice as much.
  await collectSuperteam(env).catch(() => undefined);
  listCalls = 0; detailCalls = 0; inserted = 0;
  const t0 = process.threadCpuUsage();
  for (let i = 0; i < runs; i++) await collectSuperteam(env).catch(() => undefined);
  const d = process.threadCpuUsage(t0);
  const ms = (d.user + d.system) / 1000 / runs;
  console.log("superteam in-cap run cpu ms", ms, { listCalls, detailCalls, inserted });
  expect(listCalls).toBe(runs * pagesPerRun);
  expect(detailCalls).toBe(runs * detailsPerRun);
  if (detailsPerRun) expect(inserted).toBe(runs * detailsPerRun);
  expect(ms).toBeLessThan(10);
});
