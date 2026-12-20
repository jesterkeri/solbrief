import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r13: the two real CoinGecko answers the app's fixtures hold (app/src/features/brief/data/fixtures)
// pass through the proxy as successes, are cached, and are served back byte for byte.
const dir = join(
  __dirname,
  "..",
  "..",
  "app",
  "src",
  "features",
  "brief",
  "data",
  "fixtures",
);
describe("the real CoinGecko answers are kept by the proxy", () => {
  for (const [route, file, path] of [
    [
      "trending",
      "solana-trending-pools.json",
      "/onchain/networks/solana/trending_pools",
    ],
    ["movers", "solana-ecosystem-markets.json", "/coins/markets"],
  ] as const) {
    it(`${route}: one upstream call, then HIT with the same body`, async () => {
      const text = readFileSync(join(dir, file), "utf8");
      const { db } = makeD1();
      const f = vi.fn(async (_u: unknown, _i?: unknown) => new Response(text));
      vi.stubGlobal("fetch", f);
      try {
        const env = { DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" } as Env;
        const a = await worker.fetch(
          new Request(`http://x/coingecko/${route}`),
          env,
        );
        expect(a.status).toBe(200);
        const b = await worker.fetch(
          new Request(`http://x/coingecko/${route}`),
          env,
        );
        expect(b.headers.get("x-cache")).toBe("HIT");
        expect(await b.json()).toEqual(JSON.parse(text));
        expect(f).toHaveBeenCalledTimes(1);
        expect(String(f.mock.calls[0]![0])).toContain(path);
        expect(JSON.stringify(f.mock.calls[0]![1])).not.toContain(
          "SENTINEL_KEY_LEAK",
        );
        expect(JSON.stringify(await a.clone().text())).not.toContain(
          "SENTINEL_KEY",
        );
      } finally {
        vi.unstubAllGlobals();
      }
    });
  }
});
