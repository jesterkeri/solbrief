import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r7: random stored rows against a plain model of the spec's rules ("open", order, cap of 10,
// readable rows only, projects are jobs, sdk majors of the last 30 days newest first).
const NOW = Date.parse("2026-12-18T12:00:00.000Z");
const DAY = 86_400_000;
let seed = 99;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
const iso = (ms: number) => new Date(ms).toISOString();

type Row = { id: string; type: string; observed: number; deadline: number | null; kind: string | null; src: string; readable: boolean };

describe("GET /discover against a model", () => {
  it("matches the spec's rules on random rows", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    try {
      for (let round = 0; round < 40; round++) {
        const { db, raw } = makeD1();
        const rows: Row[] = [];
        const n = 5 + Math.floor(rnd() * 60);
        for (let i = 0; i < n; i++) {
          const type = pick(["opportunity", "opportunity", "opportunity", "sdk_major", "price_move"]);
          const edge = [0, 1, -1, DAY * 14, DAY * 14 + 1, DAY * 14 - 1, DAY * 30, DAY * 30 + 1, DAY * 30 - 1];
          const observed = NOW - (rnd() < 0.5 ? pick(edge) : Math.floor(rnd() * 40 * DAY));
          const deadline = rnd() < 0.4 ? null : NOW + (rnd() < 0.4 ? pick([0, 1, -1]) : Math.floor((rnd() - 0.3) * 20 * DAY));
          const kind = pick([null, "bounty", "hackathon", "project", "project", "weird"]);
          const src = pick(["superteam", "web", "superteam"]);
          const readable = rnd() < 0.85;
          const id = `r${round}_${i}`;
          const evidence = readable ? JSON.stringify({ source: src, ...(kind ? { listingType: kind } : {}) }) : pick(["not json", "[]", '"x"', "{bad"]);
          raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
            .run(id, type, iso(observed), "{}", evidence, deadline === null ? null : iso(deadline), iso(observed));
          rows.push({ id, type, observed, deadline, kind, src, readable });
        }
        const open = (r: Row) => r.type === "opportunity" && r.readable && (r.deadline === null ? r.observed > NOW - 14 * DAY : r.deadline > NOW);
        const byDeadline = (a: Row, b: Row) =>
          (a.deadline === null ? 1 : 0) - (b.deadline === null ? 1 : 0) || (a.deadline ?? 0) - (b.deadline ?? 0) || b.observed - a.observed || (a.id < b.id ? -1 : 1);
        const ops = rows.filter((r) => open(r) && r.kind !== "project").sort(byDeadline).slice(0, 10).map((r) => r.id);
        const jobs = rows.filter((r) => open(r) && r.kind === "project").sort(byDeadline).slice(0, 10).map((r) => r.id);
        const sdk = rows.filter((r) => r.type === "sdk_major" && r.readable && r.observed > NOW - 30 * DAY)
          .sort((a, b) => b.observed - a.observed || (a.id < b.id ? -1 : 1)).slice(0, 10).map((r) => r.id);
        const res = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
        const d = (await res.json()) as Record<string, { id: string }[]>;
        expect({ round, opportunities: d.opportunities!.map((e) => e.id) }).toEqual({ round, opportunities: ops });
        expect({ round, jobs: d.jobs!.map((e) => e.id) }).toEqual({ round, jobs });
        expect({ round, sdk: d.sdk!.map((e) => e.id) }).toEqual({ round, sdk });
      }
    } finally { vi.useRealTimers(); }
  });
});
