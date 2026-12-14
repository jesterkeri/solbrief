import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectNpm, parseLatest, parsePublishDate } from "../src/collectors/npm";

const fx = (n: string) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8"));

describe("sdk_major publish date (real recorded npm responses)", () => {
  const search = fx("npm_search_solana_kit.json");
  it("dates the release from npm search when the version matches /latest", () => {
    expect(parsePublishDate("@solana/kit", "8.6.0", search)).toBe("2026-10-28T20:02:03.258Z");
  });
  it("trusts no date for another version or another package", () => {
    expect(parsePublishDate("@solana/kit", "8.5.0", search)).toBeUndefined();
    expect(parsePublishDate("@solana/web3.js", "8.6.0", search)).toBeUndefined();
    expect(parsePublishDate("@solana/kit", "8.6.0", { objects: "nope" })).toBeUndefined();
  });
  it("observedAt is the major's release time only for X.0.0; evidence.publishedAt dates evidence.version", () => {
    const latest = fx("npm_latest_solana_kit.json"); // 8.6.0, not the first release of major 8
    const now = new Date("2026-12-10T22:00:00Z");
    const notFirst = parseLatest("@solana/kit", latest, now, "2026-10-28T20:02:03.258Z");
    expect(notFirst.event.observedAt).toBe(now.toISOString());
    expect(notFirst.event.evidence.publishedAt).toBe("2026-10-28T20:02:03.258Z");
    const first = parseLatest("@solana/kit", { ...latest, version: "9.0.0" }, now, "2026-12-09T10:00:00.000Z");
    expect(first.event.observedAt).toBe("2026-12-09T10:00:00.000Z");
    const undated = parseLatest("@solana/kit", latest, now);
    expect(undated.event.observedAt).toBe(now.toISOString());
    expect(undated.event.evidence.publishedAt).toBeUndefined();
  });
});

describe("collectNpm only reports a real new major", () => {
  function npmEnv(prevMajor: number | null) {
    const inserted: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          first: async () => (sql.startsWith("SELECT major") && prevMajor !== null ? { major: prevMajor } : null),
          run: async () => ({}),
          all: async () => ({ results: [] }),
          _sql: sql, _args: args,
        }),
      }),
      batch: async (st: { _sql: string; _args: unknown[] }[]) => st.map((x) => { if (x._sql.includes("INSERT OR IGNORE INTO events")) inserted.push(x._args); return { meta: { changes: 1 } }; }),
    };
    return { env: { DB: db } as unknown as import("../src/types").Env, inserted };
  }
  function stubNpm(version: string) {
    vi.stubGlobal("fetch", async (u: string) => u.includes("/-/v1/search")
      ? new Response(JSON.stringify({ objects: [{ package: { name: decodeURIComponent(new URL(u).searchParams.get("text")!), version, date: "2026-12-09T10:00:00.000Z" } }] }))
      : new Response(JSON.stringify({ version })));
  }
  afterEach(() => vi.unstubAllGlobals());
  it("first sight of an old major is a silent baseline", async () => {
    stubNpm("8.6.0");
    const { env, inserted } = npmEnv(null);
    await collectNpm(env);
    expect(inserted).toEqual([]);
  });
  it("first sight of a fresh X.0.0 is reported, dated by its publish time", async () => {
    stubNpm("9.0.0");
    const { env, inserted } = npmEnv(null);
    await collectNpm(env);
    expect(inserted.length).toBeGreaterThan(0);
    expect(inserted[0]).toContain("2026-12-09T10:00:00.000Z");
  });
  it("a major above the stored one is reported; the same major is not", async () => {
    stubNpm("9.0.3");
    const up = npmEnv(8);
    await collectNpm(up.env);
    expect(up.inserted.length).toBeGreaterThan(0);
    const same = npmEnv(9);
    await collectNpm(same.env);
    expect(same.inserted).toEqual([]);
  });
});
