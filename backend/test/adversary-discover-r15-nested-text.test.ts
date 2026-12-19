import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r15. Spec: "A stored row that cannot be read is left out and never takes a readable row's place."
// json_extract returns an object or an array as JSON text, so SQLite's typeof() says 'text' for a title that is not a
// string. The app reads a title only when it is a string (parseBrief cleanEvent str()), so such a web find cannot be
// drawn: the Worker must leave it out, as it does a web find with no title.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
type Lists = { opportunities: { id: string }[] | null };
const web = { source: "web", listingType: "hackathon", url: "https://example.org/h", title: "A hackathon", deadlineQuote: "Submissions close 1 Jan", foundBy: "model" };

async function discover(rows: [string, object, number][]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try {
    const { db, raw } = makeD1();
    for (const [id, evidence, days] of rows)
      raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, "opportunity", iso(-1), "{}", JSON.stringify(evidence), iso(days), iso(-1));
    const r = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
    return (await r.json()) as Lists;
  } finally { vi.useRealTimers(); }
}

describe("adversary discover r15: a text field that is an object or an array", () => {
  it.each([
    ["title is an array", { ...web, title: ["A hackathon"] }],
    ["title is an object", { ...web, title: { en: "A hackathon" } }],
    ["deadlineQuote is an array", { ...web, deadlineQuote: ["Submissions close 1 Jan"] }],
    ["deadlineQuote is an object", { ...web, deadlineQuote: { text: "Submissions close 1 Jan" } }],
  ])("ten web finds whose %s take no place from a readable listing", async (_n, bad) => {
    const rows: [string, object, number][] = [];
    for (let i = 0; i < 10; i++) rows.push([`bad_${i}`, bad, 1 + i / 100]);
    rows.push(["good", { source: "superteam", listingType: "bounty", title: "Good" }, 5]);
    const d = await discover(rows);
    expect(d.opportunities?.map((e) => e.id)).toEqual(["good"]);
  });
});
