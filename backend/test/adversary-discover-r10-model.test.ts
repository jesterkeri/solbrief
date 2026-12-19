import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Discover adversary r10: random stored rows as the collectors write them (created_at, observed_at and npm's
// publishedAt all different, several packages, many ties) against a plain model of the spec's rules.
const NOW = Date.parse("2026-12-18T12:00:00.000Z");
const DAY = 86_400_000;
let seed = 4242;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
const iso = (ms: number) => new Date(ms).toISOString();
const EDGES = [0, 1, -1, 1000, -1000, 14 * DAY, 14 * DAY + 1, 14 * DAY - 1, 30 * DAY, 30 * DAY + 1, 30 * DAY - 1];
const t = () => (rnd() < 0.5 ? NOW - pick(EDGES) : NOW - Math.floor((rnd() - 0.1) * 45 * DAY));

const WEB = { url: "https://example.org/x", title: "A listing", deadlineQuote: "Deadline: soon", foundBy: "model" };
describe("GET /discover against a model, dates independent", () => {
  it("matches the spec on random collector-shaped rows", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    try {
      for (let round = 0; round < 60; round++) {
        const { db, raw } = makeD1();
        type Op = { id: string; created: number; observed: number; deadline: number | null; kind: string | null; src: string };
        type Sdk = { id: string; observed: number; published: number; ver: string; major: number };
        const ops: Op[] = [];
        const sdks: Sdk[] = [];
        const n = 5 + Math.floor(rnd() * 50);
        for (let i = 0; i < n; i++) {
          const id = `r${round}_${i}`;
          if (rnd() < 0.7) {
            const created = t();
            const observed = rnd() < 0.5 ? created : t();
            const deadline = rnd() < 0.35 ? null : NOW + (rnd() < 0.4 ? pick([0, 1, -1, 1000, -1000]) : Math.floor((rnd() - 0.3) * 20 * DAY));
            const kind = pick([null, "bounty", "hackathon", "project", "project"]);
            const src = pick(["superteam", "web", "superteam"]);
            raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, deadline, created_at) VALUES (?,?,?,?,?,?,?)")
              .run(id, "opportunity", iso(observed), "{}", JSON.stringify({ source: src, title: "A listing", ...(src === "web" ? WEB : {}), ...(kind ? { listingType: kind } : {}) }), deadline === null ? null : iso(deadline), iso(created));
            ops.push({ id, created, observed, deadline, kind, src });
          } else {
            const published = t();
            const major = 1 + Math.floor(rnd() * 20);
            const ver = rnd() < 0.5 ? `${major}.0.0` : `${major}.${1 + Math.floor(rnd() * 9)}.${Math.floor(rnd() * 9)}`;
            // observed_at is the release time for an X.0.0, else when it was noticed (never before the release)
            const observed = ver === `${major}.0.0` ? published : published + Math.floor(rnd() * 5 * DAY);
            raw.prepare("INSERT INTO events (id, type, observed_at, subject, evidence, created_at) VALUES (?,?,?,?,?,?)")
              .run(id, "sdk_major", iso(observed), JSON.stringify({ pkg: pick(["@solana/kit", "@coral-xyz/anchor"]) }), JSON.stringify({ source: "npm", version: ver, major, publishedAt: iso(published) }), iso(observed));
            sdks.push({ id, observed, published, ver, major });
          }
        }
        const open = (r: Op) => (r.deadline === null ? r.created > NOW - 14 * DAY : r.deadline > NOW);
        const byDeadline = (a: Op, b: Op) =>
          (a.deadline === null ? 1 : 0) - (b.deadline === null ? 1 : 0) || (a.deadline ?? 0) - (b.deadline ?? 0) || b.observed - a.observed || (a.id < b.id ? -1 : 1);
        // A known kind only, and a web find only with its verifier's deadline (Codex discover r2 N5 overrules "any
        // non-project row is an opportunity"; the web rows carry the verifier's fields, as its writer stores them).
        const wantOps = ops.filter((r) => open(r) && (r.kind === "bounty" || r.kind === "hackathon") && (r.src === "superteam" || r.deadline !== null)).sort(byDeadline).slice(0, 10).map((r) => r.id);
        const wantJobs = ops.filter((r) => open(r) && r.kind === "project" && r.src === "superteam").sort(byDeadline).slice(0, 10).map((r) => r.id);
        // Published by now: a time ahead of the clock is not a release yet (Codex discover r3, finding 7, overrules the
        // window's open upper end).
        const wantSdk = sdks.filter((r) => r.published > NOW - 30 * DAY && r.published <= NOW)
          .sort((a, b) => b.published - a.published || (a.id < b.id ? -1 : 1)).slice(0, 10).map((r) => r.id);
        const res = await worker.fetch(new Request("http://x/discover"), { DB: db } as Env);
        const d = (await res.json()) as Record<string, { id: string }[] | null>;
        const ids = (l: { id: string }[] | null | undefined) => (l ? l.map((e) => e.id) : null);
        expect({ round, opportunities: ids(d.opportunities) }).toEqual({ round, opportunities: wantOps });
        expect({ round, jobs: ids(d.jobs) }).toEqual({ round, jobs: wantJobs });
        expect({ round, sdk: ids(d.sdk) }).toEqual({ round, sdk: wantSdk });
      }
    } finally { vi.useRealTimers(); }
  });
});
