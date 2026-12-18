// Token checker, adversary round 2. The plan refusal is the key's, not one token's: once CoinGecko has refused
// holders (or the holder chart) for the key's plan, asking again for another token, or for the other plan-only route,
// only spends the shared upstream budget on a refusal already known ("remembered for an hour without asking again").
import { describe, expect, it, vi } from "vitest";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const WSOL = "So11111111111111111111111111111111111111112";
const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY_123" }) as Env;
const u = (path: string) => new URL(`http://x${path}`);

describe("a plan refusal already remembered", () => {
  it("is not asked again for another token or for the other plan-only route", async () => {
    const { db } = makeD1();
    const f = vi.fn(async () => new Response(JSON.stringify({ status: { error_code: 10005 } }), { status: 401 })) as unknown as typeof fetch;
    expect((await handleProxy(env(db), "holders", u(`/coingecko/holders?address=${JUP}`), f)).status).toBe(403);
    expect(f).toHaveBeenCalledTimes(1);
    expect((await handleProxy(env(db), "holders", u(`/coingecko/holders?address=${WSOL}`), f)).status).toBe(403);
    expect((await handleProxy(env(db), "holderchart", u(`/coingecko/holderchart?address=${JUP}`), f)).status).toBe(403);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
