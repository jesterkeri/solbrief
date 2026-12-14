import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import { WATCHED_PACKAGES } from "../src/config";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass rk34. Real-SQLite D1 stand-in (test/support/d1.ts) with every migration; the registry is
// stubbed with documents shaped as the registry's /latest and /-/v1/search answers (constructed, not recorded).
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("adversary rk34 npm", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("a major's own X.0.0 release is not lost because the publish-date lookup failed once on first sight", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    let searchUp = false;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/-/v1/search")) {
        if (!searchUp) return new Response("unavailable", { status: 503 });
        const name = decodeURIComponent(new URL(u).searchParams.get("text")!);
        return new Response(JSON.stringify({ objects: [{ package: { name, version: "3.0.0", date: hoursAgo(5) } }] }));
      }
      return new Response(JSON.stringify({ version: "3.0.0" }));
    });
// Changed with the rk55c fix (disclosed): an undecided first sight now counts as a failed package, so this
    // all-lookups-failed run rejects instead of resolving; what is asserted below is unchanged.
    await expect(collectNpm(env)).rejects.toThrow("all packages failed"); // run 1: the search endpoint is down
    searchUp = true;
    await collectNpm(env); // run 2: the registry still says 3.0.0, published 5 hours ago
    const n = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'sdk_major'").get() as { n: number }).n;
    expect(n).toBe(WATCHED_PACKAGES.length); // a release 5 hours old must be announced once its date is known
  });
});
