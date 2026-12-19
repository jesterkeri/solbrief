// Token checker, adversary round 11. Whatever mix of open routes, tokens, upstream outcomes and clock jumps arrives,
// the Worker never makes more than 30 CoinGecko calls in any 60 seconds or 3000 in a calendar day, only calls
// allowlisted URLs, and never puts the key in a URL.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleProxy, OPEN_BUDGET } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  for (; n > 0n; n /= 58n) s = B58[Number(n % 58n)] + s;
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const addr = (seed: number) => b58(Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 7 : i === 1 ? seed >> 8 : i === 2 ? seed & 255 : 9 + i)));
let rng = 12345;
const rand = (n: number) => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n; };

describe("the open routes' budget under a random mix", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`seed ${seed}: at most 30 calls in any 60 s and 3000 a day`, async () => {
      rng = seed * 7919;
      const { db } = makeD1();
      const times: number[] = [];
      const urls: string[] = [];
      const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        times.push(Date.now()); urls.push(String(url));
        expect(String(url)).not.toContain("SENTINEL");
        expect(JSON.stringify(init?.headers ?? {})).toContain("SENTINEL_KEY_123");
        const k = rand(10);
        if (k === 0) return new Response("{}", { status: 404 });
        if (k === 1) return new Response("{}", { status: 500 });
        if (k === 2) return new Response("{}", { status: 403 });
        if (k === 3) throw new Error("network down");
        return new Response(JSON.stringify({ data: { id: "x" } }));
      }) as unknown as typeof fetch;
      const routes = ["token", "tokeninfo", "holders", "holderchart", "chart", "search"];
      let t = Date.parse("2026-12-18T23:00:00Z");
      const statuses = new Set<number>();
      for (let i = 0; i < 4000; i++) {
        // mostly bursts inside a second, sometimes a jump to a minute edge or past midnight
        const j = rand(20);
        t += j === 0 ? 59_000 + rand(2000) : j === 1 ? 61_000 : j === 2 ? 3_600_000 : rand(400);
        vi.setSystemTime(new Date(t));
        const r = routes[rand(routes.length)]!;
        const a = addr(rand(150));
        const q = r === "search" ? `query=tok${rand(150)}` : r === "chart" ? `pool=${addr(rand(150))}&token=${a}` : `address=${a}`;
        const res = await handleProxy(env(db), r, u(`/coingecko/${r}?${q}`), f);
        statuses.add(res.status);
        expect([200, 403, 404, 429, 502]).toContain(res.status);
      }
      expect(times.length).toBeGreaterThan(100);
      const sorted = [...times].sort((x, y) => x - y);
      for (let i = 0; i < sorted.length; i++) {
        let n = 0;
        for (let k = i; k < sorted.length && sorted[k]! < sorted[i]! + 60_000; k++) n++;
        expect(n, `calls in 60 s from ${new Date(sorted[i]!).toISOString()}`).toBeLessThanOrEqual(OPEN_BUDGET.perMinute);
      }
      const perDay = new Map<string, number>();
      for (const x of times) perDay.set(new Date(x).toISOString().slice(0, 10), (perDay.get(new Date(x).toISOString().slice(0, 10)) ?? 0) + 1);
      for (const [, n] of perDay) expect(n).toBeLessThanOrEqual(OPEN_BUDGET.perDay);
      for (const url of urls) expect(url).toMatch(/^https:\/\/pro-api\.coingecko\.com\/api\/v3\/onchain\/(search\/pools\?|networks\/solana\/(tokens\/[1-9A-HJ-NP-Za-km-z]{32,44}(\/info|\/top_holders|\/holders_chart)?(\?|$)|pools\/[1-9A-HJ-NP-Za-km-z]{32,44}\/ohlcv\/hour\?))/);
    }, 60_000);
  }
});
