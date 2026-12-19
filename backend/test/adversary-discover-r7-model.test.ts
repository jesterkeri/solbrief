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
          // A release row as the npm collector stores one whose time is its release time (Codex discover r1 F2).
          // Each row as its writer stores it (fixtures made realistic for Codex discover r2 N5): a release names its watched
          // package, and a web find carries the verifier's link, title, quote and model.
          const web = src === "web" ? { url: "https://example.org/x", title: "A listing", deadlineQuote: "Deadline: soon", foundBy: "model" } : {};
          const good = type === "sdk_major" ? { source: "npm", version: "4.0.0", major: 4, publishedAt: iso(observed) } : { source: src, title: "A listing", ...web, ...(kind ? { listingType: kind } : {}) };
          const evidence = readable ? JSON.stringify(good) : pick(["not json", "[]", '"x"', "{bad"]);
          raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
            .run(id, type, iso(observed), type === "sdk_major" ? '{"pkg":"@solana/kit"}' : "{}", evidence, deadline === null ? null : iso(deadline), iso(observed));
          rows.push({ id, type, observed, deadline, kind, src, readable });
        }
        const inWindow = (r: Row) => r.type === "opportunity" && (r.deadline === null ? r.observed > NOW - 14 * DAY : r.deadline > NOW);
        const open = (r: Row) => inWindow(r) && r.readable;
        const byDeadline = (a: Row, b: Row) =>
          (a.deadline === null ? 1 : 0) - (b.deadline === null ? 1 : 0) || (a.deadline ?? 0) - (b.deadline ?? 0) || b.observed - a.observed || (a.id < b.id ? -1 : 1);
        // A known kind only, and a web find only with the deadline its verifier read (Codex discover r2 N5, which overrules
        // the earlier rule that any non-project row is an opportunity).
        const ops = rows.filter((r) => open(r) && (r.kind === "bounty" || r.kind === "hackathon") && (r.src === "superteam" || r.deadline !== null))
          .sort(byDeadline).slice(0, 10).map((r) => r.id);
        // Jobs are Superteam projects (spec); opportunities are Superteam's and the web-found ones.
        const jobs = rows.filter((r) => open(r) && r.kind === "project" && r.src === "superteam").sort(byDeadline).slice(0, 10).map((r) => r.id);
        // Published (here, observed) by now: a time ahead of the clock is not a release yet (Codex discover r3, finding 7,
        // overrules the open upper end).
        const sdk = rows.filter((r) => r.type === "sdk_major" && r.readable && r.observed > NOW - 30 * DAY && r.observed <= NOW)
          .sort((a, b) => b.observed - a.observed || (a.id < b.id ? -1 : 1)).slice(0, 10).map((r) => r.id);
        // A list with no readable row but an unreadable one in its window is unreadable (null), not empty (Codex discover r1 F1).
        const bad = (rs: Row[], list: string[]) => (list.length === 0 && rs.some((r) => !r.readable) ? null : list);
        const unreadOps = rows.filter((r) => inWindow(r));
        const sdkWindow = rows.filter((r) => r.type === "sdk_major" && r.observed > NOW - 30 * DAY);
        const res = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
        const d = (await res.json()) as Record<string, { id: string }[] | null>;
        const ids = (l: { id: string }[] | null | undefined) => (l ? l.map((e) => e.id) : null);
        expect({ round, opportunities: ids(d.opportunities) }).toEqual({ round, opportunities: bad(unreadOps, ops) });
        // An unreadable row has no kind that can be read, so it may be a job or a bounty: it counts against both lists
        // (Codex discover r2 N1, which overrules "an unreadable row is a bounty").
        expect({ round, jobs: ids(d.jobs) }).toEqual({ round, jobs: bad(unreadOps, jobs) });
        expect({ round, sdk: ids(d.sdk) }).toEqual({ round, sdk: bad(sdkWindow, sdk) });
      }
    } finally { vi.useRealTimers(); }
  });
});
