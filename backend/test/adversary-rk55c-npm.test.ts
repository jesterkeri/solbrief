import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import { WATCHED_PACKAGES } from "../src/config";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); });

// From pass rk55c's suspicion, confirmed by reading and fixed: on first sight of a major's X.0.0 whose
// publish-date lookup failed, the package was skipped without counting as a failure, so a lasting search
// outage recorded a clean run with nothing stored. It now counts as a failed package.
describe("rk55c npm: an undecided first sight is a failure, not a clean run", () => {
  it("search down for every package: the run fails", async () => {
    const { db } = makeD1();
    vi.stubGlobal("fetch", async (u: string) => u.includes("/-/v1/search") ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ version: "3.0.0" })));
    await expect(collectNpm({ DB: db } as unknown as Env)).rejects.toThrow("all packages failed");
  });
  it("search down for one package: a partial run that names it", async () => {
    const { db } = makeD1();
    const bad = WATCHED_PACKAGES[0]!;
    vi.stubGlobal("fetch", async (u: string) => {
      if (!u.includes("/-/v1/search")) return new Response(JSON.stringify({ version: "3.0.0" }));
      const name = decodeURIComponent(new URL(u).searchParams.get("text")!);
      if (name === bad) return new Response("down", { status: 503 });
      return new Response(JSON.stringify({ objects: [{ package: { name, version: "3.0.0", date: new Date(Date.now() - 3_600_000).toISOString() } }] }));
    });
    await expect(collectNpm({ DB: db } as unknown as Env)).rejects.toThrow(new RegExp(`npm partly failed .*${bad.replace(/[/@.]/g, "\\$&")}: publish date unavailable`));
  });
});
