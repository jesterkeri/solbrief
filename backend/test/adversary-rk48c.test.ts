import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// Adversary pass rk48c. Spec (brief, stated rule rk45, rk47c): details go to listings not yet stored, at
// most 35 per run, "so every listing within those bounds is stored over later runs". Real-world condition:
// the upstream details call fails (404 / 500) for a block of listings and keeps failing; the cron runs
// hourly ("7 * * * *"). Payloads constructed: list items {slug,status}, details {slug,status,...}.
describe("rk48c listings whose detail call keeps failing do not starve the healthy ones", () => {
  it("150 listings with failing details ahead of 10 healthy ones: every healthy one is stored within 48 hourly runs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const items = Array.from({ length: 160 }, (_, i) => ({ slug: `h-${i}`, status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify(items));
      if (url.pathname.includes("/details/")) {
        const n = Number(url.pathname.split("/h-")[1]);
        if (n < 150) return new Response("{}", { status: 404 });
        return new Response(JSON.stringify({ slug: `h-${n}`, status: "OPEN", type: "hackathon", title: `Healthy ${n}`, skills: [{ skills: "Rust" }] }));
      }
      return new Response("[]");
    });
    for (let run = 0; run < 48; run++) {
      await collectSuperteam(env).catch(() => undefined);
      vi.setSystemTime(Date.now() + 3_600_000);
    }
    const stored = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'opportunity'").get() as { n: number }).n;
    expect(stored).toBe(10);
  });
});

describe("rk48c fix: partial runs are recorded, and a liquidity answer is read only up to the page asked for", () => {
  it("a Superteam run whose page 2 fails records ok=0 with what it stored and the upstream reason", async () => {
    const { runCollector } = await import("../src/runner");
    const { db } = makeD1();
    const page1 = Array.from({ length: 50 }, (_, i) => ({ id: `id-${i}`, slug: `l-${i}`, type: "bounty", status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live") return url.searchParams.getAll("excludeIds[]").length ? new Response("busy", { status: 503 }) : new Response(JSON.stringify(page1));
      if (url.pathname === "/api/hackathon") return new Response("[]");
      const slug = url.pathname.split("/").pop()!;
      return new Response(JSON.stringify({ slug, title: `T ${slug}`, status: "OPEN", type: "bounty", skills: [{ skills: "Rust", subskills: [] }] }));
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    await runCollector({ DB: db } as Env, "superteam", () => collectSuperteam({ DB: db } as Env));
    const row = await db.prepare("SELECT ok, inserted, error FROM collector_runs WHERE collector = 'superteam'").first<{ ok: number; inserted: number; error: string }>();
    expect(row).toEqual({ ok: 0, inserted: 35, error: expect.stringMatching(/^superteam list partly failed \(35 stored\): page 2: upstream status 503$/) });
  });
  it("a liquidity answer with 60 transactions yields at most the 50 rows asked for", async () => {
    const { readFileSync } = await import("node:fs");
    const { parseLiquidity } = await import("../src/collectors/liquidity");
    const { STARTER_TOKENS } = await import("../src/config");
    const fx = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const base = fx.data[0];
    const rows = Array.from({ length: 60 }, (_, i) => {
      const r = structuredClone(base);
      r.id = `${base.id}-${i}`;
      r.attributes.tx_hash = base.attributes.tx_hash.slice(0, -2) + A[Math.floor(i / 10) + 1] + A[(i % 10) + 1];
      return r;
    });
    const ev = await parseLiquidity({ data: rows }, STARTER_TOKENS[0]!);
    expect(ev.length).toBe(50);
  });
});
