import { afterEach, describe, expect, it, vi } from "vitest";
import { robotsAllows, scanPage, statesExactly, verify } from "../src/collectors/discovery";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { cpuMs } from "./cpu";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const cand = { title: "x", url: "https://hack.example.org/solana", kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026" };

describe("adversary r16", () => {
  it("A1 robots and page of one invocation together stay under 10 ms CPU (hostile 64 KB robots.txt of newlines + 128 KB entity page)", () => {
    // Each step alone is near 9 ms and 7 ms on this machine; verify runs both in one invocation.
    const robots = "\n".repeat(65536);
    const page = "&amp;".repeat(26000);
    expect(cpuMs(() => { robotsAllows(robots, "/solana"); scanPage(page); }, 10)).toBeLessThan(10);
  });

  it("B1 robots rule /*? disallows a URL that ends in a bare '?' (the request we send is /p?)", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      fetched.push(u);
      if (u.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /*?\n");
      return new Response(`<html><head><title>Real Title</title></head><body>Solana hackathon. Submissions close December 20, 2026</body></html>`);
    });
    const e = await verify({ ...cand, url: "https://hack.example.org/p?" }, NOW, new Map());
    expect(fetched).not.toContain("https://hack.example.org/p?");
    expect(e).toBeUndefined();
  });

  it("C1 prize '5 SOL' is not stated by a page that says '0.5 SOL'", () => {
    expect(statesExactly("prize pool: 0.5 sol for the winner", "5 sol")).toBe(false);
  });
  it("C2 prize '$5' is not stated by a page that says '$5 million'", () => {
    expect(statesExactly("prize pool: $5 million", "$5")).toBe(false);
  });
  it("C3 verify keeps no prize the page does not state ('5 SOL' vs '0.5 SOL')", async () => {
    vi.stubGlobal("fetch", async (u: string) => u.endsWith("/robots.txt") ? new Response("", { status: 404 })
      : new Response(`<html><head><title>Real Title</title></head><body>Solana hackathon, prize 0.5 SOL. Submissions close December 20, 2026</body></html>`));
    const e = await verify({ ...cand, prize: "5 SOL" }, NOW, new Map());
    expect(e).toBeDefined();
    expect(e?.evidence.prizeText).toBeUndefined();
  });

  it("D1 a closed Superteam listing whose detail deadline is a past number is not stored", async () => {
    const stored: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
      batch: async (s: { sql: string; args: unknown[] }[]) => s.map((x) => { if (/INTO events/.test(x.sql)) stored.push(x.args); return { meta: { changes: 1 } }; }),
    };
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) return new Response(JSON.stringify({ slug: "old-one", status: "OPEN", title: "Old", type: "bounty", deadline: 1700000000000 }));
      if (u.includes("/api/hackathon")) return new Response("[]");
      return new Response(JSON.stringify([{ id: "i1", slug: "old-one", type: "bounty", status: "OPEN" }]));
    });
    await collectSuperteam({ DB: db as unknown as D1Database } as Env);
    expect(stored).toHaveLength(0);
  });
});
