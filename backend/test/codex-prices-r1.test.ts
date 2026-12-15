// Codex prices r1, finding 1: the quota promise must hold across Worker isolates, not only inside one. Each
// isolate is a fresh copy of the proxy module (its own in-flight map); all share one D1 with the real schema.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

type Proxy = typeof import("../src/proxy");
const isolates = async (n: number): Promise<Proxy[]> => {
  const out: Proxy[] = [];
  for (let i = 0; i < n; i++) { vi.resetModules(); out.push(await import("../src/proxy")); }
  return out;
};
const url = new URL("http://x/coingecko/price?ids=bonk");
const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const upstream = (answer: () => Response) => {
  const f = vi.fn(async () => { await new Promise((r) => setTimeout(r, 20)); return answer(); });
  return f as typeof f & typeof fetch;
};
const ok = (usd: number) => upstream(() => new Response(JSON.stringify({ bonk: { usd } })));
const expire = (raw: ReturnType<typeof makeD1>["raw"], by: number) => raw.prepare("UPDATE cache SET expires_at = expires_at - ?").run(by);

describe("one CoinGecko call per refresh across isolates", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("a burst over 12 isolates on an empty cache makes one call, and everyone gets its answer", async () => {
    const { db } = makeD1();
    const f = ok(1);
    const all = await isolates(12);
    expect(new Set(all.map((p) => p.handleProxy)).size).toBe(12);
    const rs = await Promise.all(all.map((p) => p.handleProxy(env(db), "price", url, f)));
    expect(f).toHaveBeenCalledTimes(1);
    for (const r of rs) { expect(r.status).toBe(200); expect(await r.json()).toEqual({ bonk: { usd: 1 } }); }
  });

  it("a burst when the cache has just run out makes one call; the others get the last answer, marked not to be kept", async () => {
    const { db, raw } = makeD1();
    const all = await isolates(6);
    await all[0]!.handleProxy(env(db), "price", url, ok(1));
    expire(raw, 61);
    const f = ok(2);
    const rs = await Promise.all(all.map((p) => p.handleProxy(env(db), "price", url, f)));
    expect(f).toHaveBeenCalledTimes(1);
    const seen = await Promise.all(rs.map(async (r) => ({ cache: r.headers.get("x-cache"), control: r.headers.get("cache-control"), usd: ((await r.json()) as { bonk: { usd: number } }).bonk.usd })));
    expect(seen.filter((s) => s.usd === 2)).toHaveLength(1);
    for (const s of seen.filter((x) => x.usd === 1)) expect(s).toEqual({ cache: "STALE", control: "no-store", usd: 1 });
  });

  it("an answer that ran out long ago is not given as a stand-in", async () => {
    const { db, raw } = makeD1();
    const [a, b] = await isolates(2);
    await a!.handleProxy(env(db), "price", url, ok(1));
    expire(raw, 3600);
    const f = ok(2);
    const rs = await Promise.all([a!, b!].map((p) => p.handleProxy(env(db), "price", url, f)));
    expect(f).toHaveBeenCalledTimes(1);
    for (const r of rs) expect(await r.json()).toEqual({ bonk: { usd: 2 } });
  });

  it("a failing upstream is called once for the burst, and everyone is told", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeD1();
    const f = upstream(() => new Response("no", { status: 500 }));
    const rs = await Promise.all((await isolates(6)).map((p) => p.handleProxy(env(db), "price", url, f)));
    expect(f).toHaveBeenCalledTimes(1);
    for (const r of rs) expect(r.status).toBe(502);
  });

  it("when answers cannot be stored, one after another still makes one call", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const { db } = makeD1();
      const broken = { ...db, prepare: (sql: string) => {
        const st = db.prepare(sql);
        return { bind: (...a: unknown[]) => sql.startsWith("INSERT") && !String(a[0]).startsWith("lease:")
          ? { run: async () => { throw new Error("disk full"); } } : st.bind(...a) };
      } } as unknown as D1Database;
      const f = ok(1);
      const statuses: number[] = [];
      for (const p of await isolates(3)) {
        const r = p.handleProxy(env(broken), "price", url, f);
        await vi.advanceTimersByTimeAsync(20_000);
        statuses.push((await r).status);
      }
      expect(f).toHaveBeenCalledTimes(1);
      expect(statuses).toEqual([200, 502, 502]);
    } finally { vi.useRealTimers(); }
  });

  it("when the lease cannot be taken, CoinGecko is not called", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      const { db } = makeD1();
      const broken = { ...db, prepare: (sql: string) => { if (sql.startsWith("INSERT")) throw new Error("locked"); return db.prepare(sql); } } as unknown as D1Database;
      const f = ok(1);
      const [p] = await isolates(1);
      const r = p!.handleProxy(env(broken), "price", url, f);
      await vi.advanceTimersByTimeAsync(20_000);
      expect((await r).status).toBe(502);
      expect(f).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
