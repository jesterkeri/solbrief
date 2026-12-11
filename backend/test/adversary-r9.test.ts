import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verify } from "../src/collectors/discovery";
import { collectSuperteam } from "../src/collectors/superteam";
import { parseEventsQuery } from "../src/index";
import type { Env } from "../src/types";

afterEach(() => vi.unstubAllGlobals());
const NOW = new Date("2026-12-11T00:00:00Z");
const URL_ = "https://hack.example.org/solana";
const quote = "Submissions close December 20, 2026";
const base = { title: "x", url: URL_, kind: "hackathon" as const, deadline: "2026-12-20T23:59:00Z", deadlineQuote: quote };
function stubWeb(html: string) {
  vi.stubGlobal("fetch", async (u: string) =>
    u.endsWith("/robots.txt") ? new Response("", { status: 404 }) : u === URL_ ? new Response(html) : new Response("nf", { status: 404 }));
}
const wrap = (head: string, body: string) => `<html><head>${head}</head><body>${body}</body></html>`;

describe("adversary r9: discovery page scan", () => {
  it("text inside a hidden element is not revealed by a longer closing tag that starts with the same letters", async () => {
    // Browser: everything inside <a hidden> is hidden. skipElement matches "</a" against "</abbr>".
    stubWeb(wrap("<title>Plain Page</title>", `<p>Nothing.</p><a hidden><abbr>x</abbr> Solana hackathon. ${quote}</a>`));
    expect(await verify(base, NOW, new Map())).toBeUndefined();
  });

  it("the stored title decodes numeric entities the way a browser does", async () => {
    stubWeb(wrap("<title>Colosseum&#x27;s Solana Hackathon &#8211; Build</title>", `<p>Solana hackathon. ${quote}</p>`));
    const e = await verify(base, NOW, new Map());
    expect(e?.evidence.title).toBe("Colosseum's Solana Hackathon – Build");
  });

  it("the stored title is decoded once (&amp;lt; shows as the literal text &lt;)", async () => {
    stubWeb(wrap("<title>Solana &amp;lt;Hack&amp;gt; Week</title>", `<p>Solana hackathon. ${quote}</p>`));
    const e = await verify(base, NOW, new Map());
    expect(e?.evidence.title).toBe("Solana &lt;Hack&gt; Week");
  });

  it("a prize figure that appears on the page only as a date or a count is not kept as the prize", async () => {
    stubWeb(wrap("<title>Plain Page</title>", `<p>Solana hackathon. ${quote}. 40 teams will compete.</p>`));
    for (const prize of ["2026", "20", "40"]) {
      const e = await verify({ ...base, prize }, NOW, new Map());
      expect(e).toBeDefined();
      expect(e?.evidence.prizeText, prize).toBeUndefined();
    }
  });
});

describe("adversary r9: superteam", () => {
  it("a listing whose detail shows a deadline that has passed and winners announced is not stored as open (real recorded detail)", async () => {
    const detail = JSON.parse(readFileSync(new URL("./fixtures/superteam_hackathon_detail.json", import.meta.url), "utf8"));
    expect(detail.deadline).toBe("2025-04-15T08:03:46.030Z"); // provenance: real response fetched 2026-12-10
    const inserted: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ sql, args, all: async () => ({ results: [] }) }) }),
      batch: async (st: { sql: string; args: unknown[] }[]) => st.map((x) => { if (x.sql.includes("INTO events")) inserted.push(x.args); return { meta: { changes: 1 } }; }),
    };
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname.includes("/details/")) return new Response(JSON.stringify(detail));
      return new Response(JSON.stringify(url.pathname === "/api/hackathon" ? [{ id: "h1", slug: detail.slug, type: "hackathon", status: "OPEN" }] : []));
    });
    await collectSuperteam({ DB: db as unknown as D1Database } as Env);
    expect(inserted).toHaveLength(0);
  });

  it("a run stays inside 50 subrequests (fetch + D1 calls + the runner write) even when the hackathon list is long", async () => {
    let n = 0;
    const call = (sql: string, args: unknown[] = []) => ({ sql, args, bind: (...a: unknown[]) => call(sql, a), all: async () => { n++; return { results: [] }; }, run: async () => { n++; return {}; }, first: async () => { n++; return null; } });
    const db = { prepare: (sql: string) => call(sql), batch: async (s: unknown[]) => { n++; return s.map(() => ({ meta: { changes: 1 } })); } };
    const hack = Array.from({ length: 2500 }, (_, i) => ({ id: `h${i}`, slug: `h-${i}`, type: "hackathon", status: "OPEN" }));
    vi.stubGlobal("fetch", async (u: string) => {
      n++;
      const url = new URL(u);
      if (url.pathname.includes("/details/")) return new Response("{}", { status: 404 });
      return new Response(JSON.stringify(url.pathname === "/api/hackathon" ? hack : []));
    });
    await collectSuperteam({ DB: db as unknown as D1Database } as Env).catch(() => undefined);
    expect(n + 1).toBeLessThanOrEqual(50);
  });
});

describe("adversary r9: /events", () => {
  it("a since date that does not exist (2026-02-31) is rejected, not silently moved to 2026-03-03", () => {
    expect(parseEventsQuery(new URLSearchParams("since=2026-02-31"))).toBeNull();
  });
});
