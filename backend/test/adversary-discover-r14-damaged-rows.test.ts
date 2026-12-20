import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r14. Spec: "A stored row that cannot be read is left out and never takes a readable row's place.
// ... a list whose read fails, or whose rows are all unreadable, is that section's error, never 'nothing open'."
// A stored open listing whose evidence is valid JSON but lacks what the app needs to draw it (a web find with no title)
// cannot be read, so a list holding only such rows is unreadable (null), not an empty list.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null };
const web = { source: "web", listingType: "hackathon", url: "https://example.org/h", title: "A hackathon", deadlineQuote: "Submissions close 1 Jan", foundBy: "model" };

async function discover(rows: [string, object][]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try {
    const { db, raw } = makeD1();
    for (const [id, evidence] of rows)
      raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, "opportunity", iso(-1), "{}", JSON.stringify(evidence), iso(3), iso(-1));
    const r = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
    return (await r.json()) as Lists;
  } finally { vi.useRealTimers(); }
}

describe("adversary discover r14: damaged but parseable rows", () => {
  it("the only open web find has lost its title: Opportunities is unreadable, not 'nothing open'", async () => {
    const { title: _t, ...noTitle } = web;
    const d = await discover([["web_no_title", noTitle]]);
    expect(d.opportunities).toBeNull();
  });

  it("the only open web find has lost its deadline quote: Opportunities is unreadable, not 'nothing open'", async () => {
    const { deadlineQuote: _q, ...noQuote } = web;
    const d = await discover([["web_no_quote", noQuote]]);
    expect(d.opportunities).toBeNull();
  });

  it("the only open project lost its source: Jobs is unreadable, not 'nothing open'", async () => {
    const d = await discover([["job_no_source", { listingType: "project", title: "A job" }]]);
    expect(d.jobs).toBeNull();
  });

  it("ten web finds whose title is only a no-break space take no place from a readable listing", async () => {
    const rows: [string, object][] = [];
    for (let i = 0; i < 10; i++) rows.push([`nbsp_${i}`, { ...web, title: " " }]);
    rows.push(["good", { source: "superteam", listingType: "bounty", title: "Good" }]);
    const d = await (async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      try {
        const { db, raw } = makeD1();
        rows.forEach(([id, evidence], i) =>
          raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
            .run(id, "opportunity", iso(-1), "{}", JSON.stringify(evidence), iso(i < 10 ? 1 + i / 100 : 5), iso(-1)));
        return (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as Lists;
      } finally { vi.useRealTimers(); }
    })();
    expect(d.opportunities?.map((e) => e.id)).toEqual(["good"]);
  });
});
