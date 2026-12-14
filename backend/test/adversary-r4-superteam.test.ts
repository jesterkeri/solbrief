import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam, toEvent } from "../src/collectors/superteam";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());

function stEnv() {
  const stored: { sql: string; args: unknown[] }[] = [];
  const db = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
    batch: async (s: { sql: string; args: unknown[] }[]) => {
      stored.push(...s);
      return s.map(() => ({ meta: { changes: 1 } }));
    },
  };
  return { env: { DB: db as unknown as D1Database } as Env, stored };
}

const listing = [{ slug: "real-one", type: "bounty", status: "OPEN" }];

describe("adversary r4: a detail body is not checked to be the requested listing", () => {
  it("a 200 detail body that is not a listing (error object) is skipped, not stored forever with invented values", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/")
      ? new Response(JSON.stringify({ message: "Too Many Requests" }))
      : new Response(JSON.stringify(listing)));
    const { env, stored } = stEnv();
    await collectSuperteam(env).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    // INSERT OR IGNORE never rewrites, so a stored row built from nothing is permanent.
    expect(stored.filter((s) => s.sql.includes("INTO events"))).toEqual([]);
  });
  it("a detail whose slug names a different listing is not stored under the requested slug", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/")
      ? new Response(JSON.stringify({ slug: "some-other-listing", type: "bounty", token: "USDC", rewardAmount: 5, deadline: "2026-12-30T00:00:00.000Z", isPrivate: false }))
      : new Response(JSON.stringify(listing)));
    const { env, stored } = stEnv();
    await collectSuperteam(env).catch((e) => { if (!/detail fetches failed/.test(String(e))) throw e; }); // all details failing is now a failed run (r5)
    expect(stored.filter((s) => s.sql.includes("INTO events"))).toEqual([]);
  });
});

describe("adversary r4: absent region is stored as a fake region value", () => {
  it("a listing with no region does not get region ['not specified'] (a matcher reads it as a place)", async () => {
    const e = await toEvent({ type: "bounty", isPrivate: false }, "no-region");
    expect(e.requirements?.region ?? []).not.toContain("not specified");
  });
});
