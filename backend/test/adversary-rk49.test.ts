import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm } from "../src/collectors/npm";
import { WATCHED_PACKAGES } from "../src/config";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass rk49. Spec (brief): "A later new major is always news" (npm stated rule), and hostile
// collector-shaped input "must cost at most its own item ... or other items never being processed over later
// runs". Real-world condition: a maintainer's bad dist-tag makes /latest answer a huge calendar-style major
// (20241201.0.0) for one run, then the registry is corrected. Registry documents are constructed in the shape
// of /latest ({version}) and /-/v1/search ({objects:[{package:{name,version,date}}]}).
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("rk49 npm: one bad /latest answer must not hide the next real major", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("package recorded at 4.x, one run answers 20241201.0.0, the next answers the real 5.0.0: 5.0.0 is stored as news", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const pkg = WATCHED_PACKAGES[0];
    let v = "4.2.0";
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/-/v1/search")) return new Response(JSON.stringify({ objects: [{ package: { name: pkg, version: v, date: hoursAgo(5) } }] }));
      return new Response(JSON.stringify({ version: v }));
    });
    await collectNpm(env);                      // baseline 4.2.0
    // Changed by the caller (disclosed): every watched package gets this answer, and the fix refuses it,
    // so this run fails as "all packages failed"; it is let fail here. The assertion is unchanged.
    v = "20241201.0.0"; await collectNpm(env).catch(() => {});  // bad answer
    v = "5.0.0"; await collectNpm(env);         // real next major
    const rows = raw.prepare("SELECT json_extract(evidence,'$.major') AS m FROM events WHERE type = 'sdk_major' AND json_extract(subject,'$.pkg') = ?").all(pkg) as { m: number }[];
    expect(rows.map((r) => r.m)).toContain(5);
  });
});

describe("rk49 fixes: the withdrawal names its pool, and a liquidity run with a failing pool is partial", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("a withdrawal from the tracked JUP pair says the SHACK / JUP pool, never the JUP pool", async () => {
    const { rank } = await import("../src/ranker");
    const { STARTER_TOKENS } = await import("../src/config");
    const t = STARTER_TOKENS.find((x) => x.symbol === "JUP")!;
    const e = { id: "w", type: "liquidity_withdrawal", observedAt: hoursAgo(1), subject: { token: "JUP", pool: t.pool }, evidence: { source: "coingecko", amountUsd: 60_000 } };
    const r = rank({ followedTokens: ["JUP"], followedPools: [], holdings: {}, skills: [], declaredPackages: {}, pushedEventIds: [] } as never, [e] as never, new Date());
    const text = r.reasons.w!.join(" ");
    expect(text).toContain(`the ${t.poolName} pool`);
    expect(text).not.toContain("the JUP pool");
  });
  it("one of three pools failing records ok=0 with what was stored and that pool's upstream reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { runCollector } = await import("../src/runner");
    const { collectLiquidity } = await import("../src/collectors/liquidity");
    const { STARTER_TOKENS } = await import("../src/config");
    const { db } = makeD1();
    // The other pools answer real-shaped rows (the docs example), so the stored count is not trivially 0
    // (adversary rk50c).
    const { readFileSync } = await import("node:fs");
    const fx = readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8");
    vi.stubGlobal("fetch", async (u: string) => (u.includes(STARTER_TOKENS[0]!.pool) ? new Response("busy", { status: 503 }) : new Response(fx)));
    await runCollector({ DB: db, COINGECKO_API_KEY: "k" } as unknown as Env, "liquidity", () => collectLiquidity({ DB: db, COINGECKO_API_KEY: "k" } as unknown as Env));
    const row = await db.prepare("SELECT ok, inserted, error FROM collector_runs WHERE collector = 'liquidity'").first<{ ok: number; inserted: number; error: string }>();
    const stored = (await db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'liquidity_withdrawal'").first<{ n: number }>())!.n;
    expect(stored).toBeGreaterThan(0);
    expect(row).toEqual({ ok: 0, inserted: stored, error: expect.stringMatching(new RegExp(`^liquidity partly failed \\(${stored} stored\\): ${STARTER_TOKENS[0]!.symbol}: upstream status 503$`)) });
  });
});
