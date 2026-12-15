// Codex prices r3, finding 1: a phone that kept a price answer in its HTTP cache read it again as new, so an old price
// lost its warning. No price answer may be kept by a phone, whichever way the Worker came by it.
import { expect, it, vi } from "vitest";
import { handleProxy } from "../src/proxy";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

it("a price answer is never to be kept, fetched, shared or cached", async () => {
  const env = { DB: makeD1().db, COINGECKO_API_KEY: "SENTINEL_KEY_123" } as Env;
  const f = vi.fn(async () => { await new Promise((r) => setTimeout(r, 20)); return new Response(JSON.stringify({ bonk: { usd: 1 } })); }) as unknown as typeof fetch;
  const ask = () => handleProxy(env, "price", new URL("http://x/coingecko/price?ids=bonk"), f);
  const all = [...(await Promise.all([ask(), ask()])), await ask()];
  expect(all.map((r) => r.headers.get("x-cache")).sort()).toEqual(["HIT", "MISS", "SHARED"]);
  for (const r of all) expect(r.headers.get("cache-control")).toBe("no-store");
  expect(f).toHaveBeenCalledTimes(1);
});
