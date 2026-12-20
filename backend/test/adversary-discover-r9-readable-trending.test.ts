import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r9: the proxy's "can the app read any row" test for trending must agree with the app's own
// parser (app/src/features/brief/data/discover-api.ts parseTrending). A pool whose resource id is only the prefix
// "solana_" has no address once the prefix is cut, so the app drops the row; an answer made of such rows is a failed
// read in the app, and so must not be cached as a success (spec: "An upstream answer the app cannot read is not
// cached as a success").
const NOW = Date.parse("2026-12-18T12:00:00Z");
const bodies = [
  ["id is only the prefix, no address", { data: [{ id: "solana_", attributes: { name: "X / SOL" } }] }],
  ["id is only the prefix, address blank", { data: [{ id: "solana_", attributes: { name: "X / SOL", address: "" } }] }],
] as const;

describe("trending: an answer the app cannot read is not a cached success", () => {
  for (const [label, body] of bodies) {
    it(label, async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      const { db } = makeD1();
      const good = { data: [{ id: "solana_x", attributes: { name: "X / SOL", address: "x" } }] };
      let answer: unknown = body;
      const f = vi.fn(async () => new Response(JSON.stringify(answer)));
      vi.stubGlobal("fetch", f);
      try {
        const env = { DB: db, COINGECKO_API_KEY: "SENTINEL_KEY" } as Env;
        const first = await worker.fetch(new Request("http://x/coingecko/trending"), env);
        expect(first.status).toBe(502);
        answer = good;
        vi.setSystemTime(NOW + 31_000); // past the failure memory, far inside the 5 minute success TTL
        const second = await worker.fetch(new Request("http://x/coingecko/trending"), env);
        expect(second.status).toBe(200);
        expect(await second.json()).toEqual(good);
      } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
    });
  }
});
