import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import { WATCHED_PACKAGES } from "../src/config";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass rk45c. Spec (brief, "Stated rule (npm first sight)"): a search that ANSWERS without a date
// for that version is a silent baseline; if the date lookup failed, the package is not recorded and the next
// run decides again. A 200 body that is not a search answer (a rate-limit or error JSON, no "objects" list)
// is a failed lookup, the same as a 503: it answers nothing about the version. Registry documents are
// constructed in the shape of /latest and /-/v1/search (not recorded).
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("rk45c npm first sight", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("a search that answers 200 with a non-search body is a failed lookup: the package is not recorded and a later run announces the X.0.0", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    let searchOk = false;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/-/v1/search")) {
        if (!searchOk) return new Response(JSON.stringify({ error: "rate limit exceeded" })); // 200, no objects
        const name = decodeURIComponent(new URL(u).searchParams.get("text")!);
        return new Response(JSON.stringify({ objects: [{ package: { name, version: "3.0.0", date: hoursAgo(5) } }] }));
      }
      return new Response(JSON.stringify({ version: "3.0.0" }));
    });
// Changed with the rk55c fix (disclosed): an undecided first sight now counts as a failed package, so this
    // all-lookups-failed run rejects instead of resolving; what is asserted below is unchanged.
    await expect(collectNpm(env)).rejects.toThrow("all packages failed");
    searchOk = true;
    await collectNpm(env);
    const n = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'sdk_major'").get() as { n: number }).n;
    expect(n).toBe(WATCHED_PACKAGES.length);
  });
});

describe("rk45c fix: which search answers count as failed", () => {
  afterEach(() => vi.unstubAllGlobals());
  const run = async (first: (name: string) => unknown) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    let second = false;
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/-/v1/search")) {
        const name = decodeURIComponent(new URL(u).searchParams.get("text")!);
        return new Response(JSON.stringify(second ? { objects: [{ package: { name, version: "3.0.0", date: hoursAgo(5) } }] } : first(name)));
      }
      return new Response(JSON.stringify({ version: "3.0.0" }));
    });
    // Changed with the rk55c fix (disclosed): a failed lookup on first sight now fails the run, while the
    // control's answered lookup does not; the first run's outcome is not what these tests assert.
    await collectNpm(env).catch(() => undefined);
    second = true;
    await collectNpm(env);
    return (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'sdk_major'").get() as { n: number }).n;
  };
  it("an entry for the exact version with an unreadable date is a failed lookup: announced on the next run", async () => {
    expect(await run((name) => ({ objects: [{ package: { name, version: "3.0.0", date: "not a date" } }] }))).toBe(WATCHED_PACKAGES.length);
  });
  it("an answer without the version, or with no date field for it, stays a silent baseline (control)", async () => {
    expect(await run(() => ({ objects: [] }))).toBe(0);
    expect(await run((name) => ({ objects: [{ package: { name, version: "3.0.0" } }] }))).toBe(0);
    expect(await run((name) => ({ objects: [{ package: { name, version: "2.9.0", date: hoursAgo(5) } }] }))).toBe(0);
  });
});
