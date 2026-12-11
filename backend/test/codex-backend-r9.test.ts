import { afterEach, describe, expect, it, vi } from "vitest";
import { scanPage, verify } from "../src/collectors/discovery";
import { collectSuperteam } from "../src/collectors/superteam";
import { runCollector } from "../src/runner";

// Codex backend r9 findings 1 to 6, adapted from the reviewer's scratch probes (constructed inputs,
// stubbed fetch and D1; no live calls).
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const NOW = new Date("2026-12-11T00:00:00Z");
const cand = { title: "x", url: "https://hack.example.org/solana", kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: "Submissions close December 20, 2026", prize: "$1000" };
const fakeDb = () => {
  const runs: unknown[][] = [];
  const inserts: { sql: string }[] = [];
  const DB = {
    prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }), run: async () => { if (sql.includes("collector_runs")) runs.push(args); return {}; } }) }),
    batch: async (st: { sql: string }[]) => { inserts.push(...st); return st.map(() => ({ meta: { changes: 1 } })); },
  };
  return { env: { DB } as never, runs, eventInserts: () => inserts.filter((x) => x.sql.includes("INSERT OR IGNORE INTO events")) };
};
const page = (prize: string) => `<html><head><title>Real title</title></head><body>Solana hackathon. Submissions close December 20, 2026. Prize ${prize}1000</body></html>`;

describe("codex backend r9", () => {
  it("F1: an invalid upper-case named reference stays literal and backs no prize", async () => {
    expect(scanPage(page("&DOLLAR;")).text).toContain("prize &dollar;1000");
    vi.stubGlobal("fetch", async (u: string) => (u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(page("&DOLLAR;"))));
    const e = await verify(cand, NOW, new Map());
    expect(e).toBeDefined();
    expect(e?.evidence.prizeText).toBeUndefined();
  });
  it("F1: the valid lower-case reference and real upper-case names still decode", async () => {
    expect(scanPage(page("&dollar;")).text).toContain("prize $1000");
    expect(scanPage("<title>Caf&Eacute; &AMP; co</title><body>x</body>").title).toBe("Café & co");
    vi.stubGlobal("fetch", async (u: string) => (u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : new Response(page("&dollar;"))));
    expect((await verify(cand, NOW, new Map()))?.evidence.prizeText).toBe("$1000");
  });
  it("F1: a page containing the private marker character cannot forge a literal ampersand", () => {
    expect(scanPage("<title>Real title</title><body>Prize dollar;1000</body>").text).not.toContain("&dollar;");
  });

  it("F2: the run budget counts UTF-8 bytes, not characters", async () => {
    let pageNo = 0, served = 0;
    const list = (n: number) => JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ id: `${n}-${i}`, slug: `item-${n}-${i}`, status: "OPEN", pad: "é".repeat(900) })));
    const pages = [0, 1, 2].map(list);
    vi.stubGlobal("fetch", async (u: string) => {
      const body = u.includes("/api/hackathon") ? "[]" : u.includes("/details/") ? JSON.stringify({ slug: u.split("/").pop(), status: "OPEN", pad: "é".repeat(30000) }) : pages[pageNo++]!;
      served += new TextEncoder().encode(body).length;
      return new Response(body);
    });
    await collectSuperteam(fakeDb().env).catch(() => undefined);
    // The stub counts whole bodies, including one the cap stopped reading; the old code read ~700 KB.
    expect(served).toBeLessThanOrEqual(256 * 1024 + 128 * 1024);
  });

  it("F3: a listing that expires while its detail loads is not stored", async () => {
    vi.useFakeTimers(); vi.setSystemTime(NOW);
    const l = { id: "a", slug: "alpha-one", status: "OPEN", deadline: new Date(NOW.getTime() + 1000).toISOString() };
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) { vi.setSystemTime(NOW.getTime() + 2000); return new Response(JSON.stringify({ ...l, skills: [] })); }
      return new Response(JSON.stringify(u.includes("/api/hackathon") ? [] : [l]));
    });
    const db = fakeDb();
    await collectSuperteam(db.env);
    expect(db.eventInserts()).toHaveLength(0);
  });

  it("F4: some stored, some failed is recorded as a failed run with the stored count", async () => {
    const rows = ["a-one", "b-two"].map((slug, i) => ({ id: String(i), slug, status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => u.includes("/details/a-one") ? new Response(JSON.stringify(rows[0]))
      : u.includes("/details/b-two") ? new Response("x", { status: 500 })
      : new Response(JSON.stringify(u.includes("/api/hackathon") ? [] : rows)));
    const db = fakeDb();
    await runCollector(db.env, "superteam", () => collectSuperteam(db.env));
    expect(db.runs[0]![2]).toBe(0);
    expect(db.runs[0]![3]).toBe(1);
    expect(String(db.runs[0]![4])).toContain("1 of 2 superteam detail fetches failed");
    expect(db.eventInserts()).toHaveLength(1);
  });

  it("F5: a 429 (or 401/403) robots.txt is not permission to fetch the page", async () => {
    for (const status of [429, 401, 403]) {
      const seen: string[] = [];
      vi.stubGlobal("fetch", async (u: string) => { seen.push(u); return u.endsWith("/robots.txt") ? new Response("", { status }) : new Response(page("$")); });
      expect(await verify(cand, NOW, new Map())).toBeUndefined();
      expect(seen).toHaveLength(1);
    }
  });
  it("F5: a 404 or 410 robots.txt still means no restriction", async () => {
    for (const status of [404, 410]) {
      vi.stubGlobal("fetch", async (u: string) => (u.endsWith("/robots.txt") ? new Response("", { status }) : new Response(page("$"))));
      expect(await verify(cand, NOW, new Map())).toBeDefined();
    }
  });

  it("F6: a detail whose status is present but malformed is not stored", async () => {
    for (const status of [false, null, 0, "open"]) {
      const row = { id: "a", slug: "alpha-one", status: "OPEN" };
      vi.stubGlobal("fetch", async (u: string) => u.includes("/details/") ? new Response(JSON.stringify({ ...row, status }))
        : new Response(JSON.stringify(u.includes("/api/hackathon") ? [] : [row])));
      const db = fakeDb();
      await collectSuperteam(db.env).catch(() => undefined);
      expect(db.eventInserts()).toHaveLength(0);
    }
  });
});

describe("be21 follow-up: case-sensitive names in attributes", () => {
  it("&NewLine; and &Tab; (real, case-sensitive names) inside style hide the element", () => {
    for (const ref of ["&NewLine;", "&Tab;"]) {
      const t = scanPage(`<title>Real title</title><body><div style="display:${ref}none">Submissions close December 20, 2026</div>shown</body>`).text;
      expect(t).not.toContain("december 20");
      expect(t).toContain("shown");
    }
  });
  it("a style with only known references still decides by its value", () => {
    expect(scanPage(`<title>Real title</title><body><div style="color&#58;red">Submissions close December 20, 2026</div></body>`).text).toContain("december 20");
  });
});

describe("be22 follow-up: robots product token", () => {
  it("SolBriefBot/1.0 and 'SolBriefBot (compatible)' name us; SolBriefBot2 does not", async () => {
    const { robotsAllows } = await import("../src/collectors/discovery");
    expect(robotsAllows("User-agent: SolBriefBot/1.0\nDisallow: /\n\nUser-agent: *\nAllow: /\n", "/page")).toBe(false);
    expect(robotsAllows("User-agent: SolBriefBot (compatible)\nDisallow: /\n\nUser-agent: *\nAllow: /\n", "/page")).toBe(false);
    expect(robotsAllows("User-agent: solbriefbot\nDisallow: /x\n", "/x/y")).toBe(false);
    expect(robotsAllows("User-agent: SolBriefBot2\nDisallow: /\n", "/page")).toBe(true);
  });
});

describe("be23 follow-up: failed details", () => {
  it("three detail failures in a row stop the run's detail fetches, which is reported as failed", async () => {
    let details = 0;
    const rows = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, slug: `d-${i}`, status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) { details++; return new Response("x", { status: 503 }); }
      return new Response(JSON.stringify(u.includes("/api/hackathon") ? [] : rows));
    });
    const db = fakeDb();
    await runCollector(db.env, "superteam", () => collectSuperteam(db.env));
    expect(details).toBe(3);
    expect(db.runs[0]![2]).toBe(0);
  });
  it("a failure between successes does not stop the run", async () => {
    let details = 0;
    const rows = ["a-1", "b-2", "c-3", "d-4", "e-5"].map((slug, i) => ({ id: String(i), slug, status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      if (u.includes("/details/")) { details++; const slug = u.split("/").pop()!; return slug === "b-2" ? new Response("x", { status: 500 }) : new Response(JSON.stringify({ slug, status: "OPEN" })); }
      return new Response(JSON.stringify(u.includes("/api/hackathon") ? [] : rows));
    });
    const db = fakeDb();
    await runCollector(db.env, "superteam", () => collectSuperteam(db.env));
    expect(details).toBe(5);
    expect(db.runs[0]![3]).toBe(4);
  });
});

describe("be24 follow-ups: tree construction", () => {
  const vis = (body: string) => scanPage(`<title>Real title</title><body>${body}`).text;
  it("a hidden table-only element with a hidden element inside: the inner one outlives </tr>", () => {
    expect(vis("<tr hidden><label hidden></tr> w0 ")).not.toContain("w0");
  });
  it("a hidden <html> or <body> tag anywhere hides the whole page", () => {
    expect(vis(" w0 <body hidden>")).not.toContain("w0");
    expect(vis(" w0 <html style='display:none'>")).not.toContain("w0");
  });
  it("an <li> or <dt> after a hidden item starts a visible sibling (recall kept)", () => {
    const a = vis("<ul><li hidden> w0 <li> w1 </ul>");
    expect(a).not.toContain("w0");
    expect(a).toContain("w1");
    const b = vis("<dl><dd hidden> w0 <dt> w1 </dl>");
    expect(b).not.toContain("w0");
    expect(b).toContain("w1");
  });
  it("a hidden form closed cleanly ends the visible text (fail closed), never shows its contents", () => {
    const t = vis(" before <form hidden> w0 </form> after");
    expect(t).toContain("before");
    expect(t).not.toContain("w0");
  });
});
