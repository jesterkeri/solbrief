import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r18: the collector refuses a detail with no title (Codex discover r4, 6) by testing
// title.trim(), but it stores cutText(title.trim(), 200), which is "" for a title whose first grapheme cluster is
// longer than 199 UTF-16 units. Such a listing is stored with no title, which Discover can never read, and a stored
// row is never fetched again, so the section is an error for as long as the row is open.
const NOW = Date.parse("2026-12-19T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
const LONG_CLUSTER = "a" + "́".repeat(300);

describe("Discover adversary r18, a title that cutText empties", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("a stored listing always has a title Discover can read, or is not stored", async () => {
    const { db, raw } = makeD1();
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/listings/live")
        return new Response(JSON.stringify(url.searchParams.getAll("excludeIds[]").includes("x1")
          ? []
          : [{ id: "x1", slug: "job-one", status: "OPEN", type: "project", deadline: iso(5) }]));
      if (u.includes("/details/job-one"))
        return new Response(JSON.stringify({ slug: "job-one", status: "OPEN", type: "project", deadline: iso(5), title: LONG_CLUSTER }));
      return new Response("[]");
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    await collectSuperteam({ DB: db } as Env).catch(() => undefined);
    const rows = raw.prepare("SELECT evidence FROM events").all() as { evidence: string }[];
    for (const r of rows) {
      const title = (JSON.parse(r.evidence) as { title?: unknown }).title;
      expect(typeof title === "string" && title.trim() !== "", `stored evidence: ${r.evidence.slice(0, 120)}`).toBe(true);
    }
    // and the section is never an error for a listing the collector itself stored
    const res = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
    const d = (await res.json()) as { jobs: unknown[] | null };
    expect(rows.length === 0 || d.jobs?.length === 1).toBe(true);
  });
});
