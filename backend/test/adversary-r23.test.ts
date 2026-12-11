import { afterEach, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";

afterEach(() => vi.unstubAllGlobals());
const later = new Date(Date.now() + 5 * 86_400_000).toISOString();

// Spec 3: "byte caps are counted in UTF-8 bytes as received; any cap fails closed". The run reads at most
// RUN_BYTES (256 KB). Detail answers with a non-2xx status or a too-large body throw inside boundedFetch,
// so `left -= bytes` never runs, yet their bodies were pulled and decoded.
it.each([["500 status", 500, 40_000], ["200 over the detail cap, no content-length", 200, 70_000]])(
  "a run never pulls more than RUN_BYTES in total from upstream (%s details)", async (_n, status, size) => {
    let pulled = 0;
    const list = JSON.stringify(Array.from({ length: 45 }, (_, i) => ({ id: `i${i}`, slug: `l-${i}`, status: "OPEN", deadline: later })));
    const stream = (len: number) => {
      let sent = 0;
      return new ReadableStream<Uint8Array>({ pull(c) {
        if (sent >= len) { c.close(); return; }
        const n = Math.min(8192, len - sent); sent += n; pulled += n; c.enqueue(new Uint8Array(n).fill(32));
      } });
    };
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) return new Response(stream(size), { status });
      pulled += (u.includes("hackathon") ? 2 : list.length);
      return new Response(u.includes("hackathon") ? "[]" : list);
    });
    const env = { DB: {
      prepare: (sql: string) => ({ bind: () => ({ sql, all: async () => ({ results: [] }), run: async () => ({}) }) }),
      batch: async (st: unknown[]) => st.map(() => ({ meta: { changes: 1 } })),
    } } as never;
    await collectSuperteam(env).catch(() => undefined);
    expect(pulled).toBeLessThanOrEqual(256 * 1024 + 8192);
  });

// Spec 3: one invocation within 10 ms CPU whatever upstream sends. 35 detail answers of 500 with a
// 64 KB body each are all read and decoded (about 2.2 MB), since none is charged to the run budget.
it("a run whose details all answer 500 with 64 KB bodies stays under 10 ms CPU", async () => {
  const list = JSON.stringify(Array.from({ length: 45 }, (_, i) => ({ id: `i${i}`, slug: `l-${i}`, status: "OPEN", deadline: later })));
  const body = "x".repeat(64 * 1024 - 1) + "é"; // multi-byte tail keeps the decoder honest
  const bytes = new TextEncoder().encode(body).slice(0, 64 * 1024);
  vi.stubGlobal("fetch", async (u: string) => {
    if (u.includes("/details/")) return new Response(bytes.slice(), { status: 500 });
    return new Response(u.includes("hackathon") ? "[]" : list);
  });
  const env = { DB: {
    prepare: (sql: string) => ({ bind: () => ({ sql, all: async () => ({ results: [] }), run: async () => ({}) }) }),
    batch: async (st: unknown[]) => st.map(() => ({ meta: { changes: 1 } })),
  } } as never;
  await collectSuperteam(env).catch(() => undefined);
  const runs = 5, t0 = process.threadCpuUsage();
  for (let i = 0; i < runs; i++) await collectSuperteam(env).catch(() => undefined);
  const d = process.threadCpuUsage(t0);
  const ms = (d.user + d.system) / 1000 / runs;
  console.log("cpu ms", ms);
  expect(ms).toBeLessThan(10);
});
