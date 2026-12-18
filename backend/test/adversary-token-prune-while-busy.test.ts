// Token checker: pruning runs only after a successful upstream call. While the budget is spent, every new address
// still writes a lease row and a 429 marker row (no budget needed), and nothing prunes them.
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

describe("arbitrary lookups while the budget is spent", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-18T12:00:05Z")); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("the rows they leave are pruned once they are over an hour old, however many there are", async () => {
    const { db, raw } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify({ data: { id: "x" } }))) as unknown as typeof fetch;
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(i)}`), f);
    // 300 new addresses over budget: each is a 429 that costs the attacker nothing and the budget nothing.
    for (let i = 1000; i < 1300; i++) expect((await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(i)}`), f)).status).toBe(429);
    // Two hours later every one of those rows ran out long ago; the next minute's budget is spent on legitimate calls.
    vi.setSystemTime(new Date("2026-12-18T14:00:05Z"));
    for (let i = 0; i < OPEN_BUDGET.perMinute; i++) await handleProxy(env(db), "token", u(`/coingecko/token?address=${addr(5000 + i)}`), f);
    const now = Math.floor(Date.now() / 1000);
    const old = raw.prepare("SELECT COUNT(*) AS n FROM cache WHERE expires_at < ?").get(now - 3600) as { n: number };
    expect(old.n).toBe(0);
  });
});
