// Codex prices r2, F1, F5 and F7: a lease that ran out before D1 answered starts no call, an isolate that was overtaken
// stores nothing, an undated price is never an event, and an error sent as 200 is not kept as an answer.
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePriceMoves } from "../src/collectors/prices";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

type Proxy = typeof import("../src/proxy");
const isolate = async (): Promise<Proxy> => { vi.resetModules(); return import("../src/proxy"); };
const url = new URL("http://x/coingecko/price?ids=bonk");
const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const T0 = new Date("2026-12-15T12:00:00.000Z");
const at = (s: number) => vi.setSystemTime(T0.getTime() + s * 1000);
const ok = (usd: number, during = async () => {}) => vi.fn(async () => { await during(); return new Response(JSON.stringify({ bonk: { usd } })); }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const stored = (raw: ReturnType<typeof makeD1>["raw"]) =>
  raw.prepare("SELECT body, expires_at FROM cache WHERE key NOT LIKE 'lease:%'").all().map((r) => [JSON.parse(r.body as string).bonk.usd, (r.expires_at as number) - T0.getTime() / 1000]);

describe("F1: a lease covers the whole call", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("an isolate told 31 s late that it has the lease does not call, and gives the answer the next one stored", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); at(0);
    const { db } = makeD1();
    const [a, b] = [await isolate(), await isolate()];
    const fa = ok(1), fb = ok(2);
    const slow = { ...db, prepare: (sql: string) => {
      const st = db.prepare(sql);
      if (!sql.startsWith("INSERT")) return st;
      return { bind: (...v: unknown[]) => ({ run: async () => {
        const r = await st.bind(...v).run();
        at(31);
        expect((await b.handleProxy(env(db), "price", url, fb)).status).toBe(200);
        return r;
      } }) };
    } } as unknown as D1Database;
    const res = await a.handleProxy(env(slow), "price", url, fa);
    expect(await res.json()).toEqual({ bonk: { usd: 2 } });
    expect([fa.mock.calls.length, fb.mock.calls.length]).toEqual([0, 1]);
  });

  it("an answer that comes after another isolate took over does not replace the newer one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); at(0);
    const { db, raw } = makeD1();
    const [a, b] = [await isolate(), await isolate()];
    await a.handleProxy(env(db), "price", url, ok(1, async () => { at(31); await b.handleProxy(env(db), "price", url, ok(2)); }));
    expect(stored(raw)).toEqual([[2, 91]]);
  });

  it("no lease is given while a fresh answer is stored", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); at(0);
    const { db } = makeD1();
    const p = await isolate();
    await p.handleProxy(env(db), "price", url, ok(1));
    at(40); // the lease ran out, the answer has not; this isolate's first look missed it
    let first = true;
    const blind = { ...db, prepare: (sql: string) => {
      if (first && sql.startsWith("SELECT")) { first = false; return { bind: () => ({ first: async () => null }) }; }
      return db.prepare(sql);
    } } as unknown as D1Database;
    const f = ok(2);
    expect(await (await (await isolate()).handleProxy(env(blind), "price", url, f)).json()).toEqual({ bonk: { usd: 1 } });
    expect(f).not.toHaveBeenCalled();
  });
});

it("F7: an error sent with status 200 is a failure, and the prices before it are not replaced by it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const body of [{ error: "temporarily unavailable" }, { status: { error_code: 429 } }, null, "no"]) {
    const { db, raw } = makeD1();
    const res = await (await isolate()).handleProxy(env(db), "price", url, (async () => new Response(JSON.stringify(body))) as typeof fetch);
    expect(res.status, JSON.stringify(body)).toBe(502);
    expect(raw.prepare("SELECT body FROM cache WHERE key NOT LIKE 'lease:%'").all()).toEqual([{ body: "__upstream_failed__" }]);
  }
});

it("F5: a price with no reading time is not an event", async () => {
  expect(await parsePriceMoves({ seeker: { usd: 0.008, usd_24h_change: 21 } }, T0)).toEqual([]);
});
