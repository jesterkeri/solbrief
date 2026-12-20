import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r16. Spec: "A stored row that cannot be read is left out and never takes a readable row's place"
// and "Real data or a clear error: no placeholders". The Superteam collector stores a listing whose detail has no title
// (backend/src/collectors/superteam.ts toEvent: title only when present), and the app draws such a row as the
// placeholder "Untitled listing" (describe-event.ts). A web find without a title is already unreadable (r14); a
// Superteam listing is drawn from the same title, so one without it is not a readable row either.
const NOW = Date.parse("2026-12-18T12:00:00Z");
const iso = (days: number) => new Date(NOW + days * 86_400_000).toISOString();
type Lists = { opportunities: { id: string }[] | null; jobs: { id: string }[] | null };

async function discover(rows: [string, object, number][]) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  try {
    const { db, raw } = makeD1();
    for (const [id, evidence, days] of rows)
      raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(id, "opportunity", iso(-1), "{}", JSON.stringify(evidence), iso(days), iso(-1));
    return (await (await worker.fetch(new Request("http://x/discover"), { DB: db } as Env)).json()) as Lists;
  } finally { vi.useRealTimers(); }
}

describe("adversary discover r16: Superteam listings with no title", () => {
  it("ten open bounties with no title take no place from a titled one", async () => {
    const rows: [string, object, number][] = [];
    for (let i = 0; i < 10; i++) rows.push([`notitle_${i}`, { source: "superteam", listingType: "bounty" }, 1 + i / 100]);
    rows.push(["titled", { source: "superteam", listingType: "bounty", title: "A real bounty" }, 5]);
    const d = await discover(rows);
    expect(d.opportunities?.map((e) => e.id)).toEqual(["titled"]);
  });

  it("the only open project has no title: Jobs is unreadable, not a row drawn as 'Untitled listing'", async () => {
    const d = await discover([["job_notitle", { source: "superteam", listingType: "project" }, 3]]);
    expect(d.jobs).toBeNull();
  });
});
