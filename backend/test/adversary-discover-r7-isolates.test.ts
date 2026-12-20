import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r7: many Worker isolates (each its own module copy, so no shared in-flight map) ask for the
// two new routes at once, with and without a slow or failing upstream. CoinGecko must see one call per key.
describe("proxy leases on the Discover routes", () => {
  const env = (db: D1Database) => ({ DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" }) as Env;
  const isolate = async () => { vi.resetModules(); return (await import("../src/index")).default; };

  for (const [route, body] of [["trending", { data: [{ id: "solana_x", attributes: { name: "A / B", address: "x" } }] }], ["movers", [{ id: "bonk", symbol: "bonk", name: "Bonk", price_change_percentage_24h_in_currency: 4.2, total_volume: 250000, current_price: 0.00002 }]]] as const) {
    for (const mode of ["ok", "fail"] as const) {
      it(`${route} (${mode}): 8 isolates at once make one upstream call`, async () => {
        const { db } = makeD1();
        const f = vi.fn(async (_u: unknown, _i?: unknown) => {
          await new Promise((r) => setTimeout(r, 150));
          return mode === "ok" ? new Response(JSON.stringify(body)) : new Response("nope", { status: 500 });
        });
        vi.stubGlobal("fetch", f);
        try {
          const workers = await Promise.all(Array.from({ length: 8 }, isolate));
          const rs = await Promise.all(workers.map((w) => w.fetch(new Request(`http://x/coingecko/${route}`), env(db))));
          expect(f).toHaveBeenCalledTimes(1);
          for (const r of rs) expect(r.status).toBe(mode === "ok" ? 200 : 502);
          // and the next wave, still inside the cache or failure memory, makes none
          const again = await Promise.all(workers.map((w) => w.fetch(new Request(`http://x/coingecko/${route}`), env(db))));
          expect(f).toHaveBeenCalledTimes(1);
          for (const r of again) expect(r.status).toBe(mode === "ok" ? 200 : 502);
        } finally { vi.unstubAllGlobals(); }
      }, 30_000);
    }
  }
});
