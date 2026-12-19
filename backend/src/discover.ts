import { rowToEvent } from "./store";
import type { Env, Event } from "./types";

// GET /discover: the stored Superteam listings and SDK releases the Discover tab lists, no personal profile.
//   opportunities  open bounties and hackathons: Superteam's, and the verified ones found on the web
//   jobs           open Superteam projects (a project is a job: evidence.listingType "project")
//   sdk            major releases of the watched packages whose release time is known, released in the last 30 days
// "Open" means the deadline is still ahead, or there is none and we first found the listing in the last 14 days
// (created_at: a listing published long ago but found today is new to us; Codex discover r1 F3).
// Soonest deadline first for listings, newest first for releases. Each list is capped, in its own query.
//
// Each list is read on its own (Codex discover r1 F4): a list whose read fails, or whose rows are all unreadable, is
// null, which the app shows as that section's error, never as "nothing open" (F1). The other lists still come back.
export const DISCOVER_LIMIT = 10;
const DAY = 86_400_000;

export type Discover = { now: string; opportunities: Event[] | null; jobs: Event[] | null; sdk: Event[] | null };

// A JSON field of evidence, or NULL when evidence is not JSON (json_extract raises an error on malformed JSON).
const ev = (path: string) => `(CASE WHEN json_valid(evidence) THEN json_extract(evidence, '${path}') END)`;
const isObject = (col: string) => `(CASE WHEN json_valid(${col}) THEN json_type(${col}) END) IS 'object'`;
// A row the app can read and draw: text identity and times, object subject and evidence, readable requirements.
// rowToEvent parses subject, evidence and, when set, requirements; the app drops an event whose id, type or time is
// not text, or whose subject or evidence is not an object. Checked here, before the limit, so such a row never takes
// a readable row's place (adversary r1, r2; Codex discover r1 F5).
// IS, not =, so a NULL (malformed JSON) is false, never NULL: NOT VALID must be true for such a row.
const VALID = [
  `typeof(id) = 'text'`,
  `typeof(observed_at) = 'text'`,
  `(deadline IS NULL OR typeof(deadline) = 'text')`,
  isObject("subject"),
  isObject("evidence"),
  `(requirements IS NULL OR requirements = '' OR json_valid(requirements))`,
].join(" AND ");

// where: the row's place in the list by its columns and its kind; extra: what a readable row must also be to be listed.
type Part = { where: string; extra: string; order: string; args: unknown[] };

// Rows for one list, and how many rows that list should have had (the listed ones, plus every unreadable row that
// belongs to it). Rows came back for none of them: the list is unreadable (null).
async function part(env: Env, name: string, p: Part): Promise<Event[] | null> {
  try {
    const n = p.args.length;
    const [rows, count] = await env.DB.batch([
      env.DB.prepare(`SELECT * FROM events WHERE ${p.where} AND ${VALID} AND ${p.extra} ORDER BY ${p.order} LIMIT ?${n + 1}`)
        .bind(...p.args, DISCOVER_LIMIT),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM events WHERE ${p.where} AND (NOT (${VALID}) OR ${p.extra})`).bind(...p.args),
    ]);
    // A backstop: a row that still fails to read is left out.
    const read = rows!.results.flatMap((x) => {
      try { return [rowToEvent(x as Record<string, unknown>)]; } catch { return []; }
    });
    const wanted = Number((count!.results[0] as { n?: unknown } | undefined)?.n ?? 0);
    return wanted > 0 && read.length === 0 ? null : read;
  } catch (e) {
    console.error(`[discover] ${name} failed: ${(e as Error)?.name}`);
    return null;
  }
}

export async function loadDiscover(env: Env, now: Date): Promise<Discover> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = now.getTime();
  const kind = `COALESCE(${ev("$.listingType")}, '')`;
  const open = `type = 'opportunity' AND ((deadline IS NULL AND COALESCE(created_at, observed_at) > ?2) OR deadline > ?1)`;
  // A row's kind decides its list even when it cannot be read; evidence that is not JSON has none and is a bounty.
  const listing = (isKind: string, extra: string): Part => ({
    where: `${open} AND ${isKind}`,
    extra,
    order: "deadline IS NULL, deadline ASC, observed_at DESC, id",
    args: [iso(t), iso(t - 14 * DAY)],
  });
  const [opportunities, jobs, sdk] = await Promise.all([
    part(env, "opportunities", listing(`${kind} != 'project'`, `${ev("$.source")} IN ('superteam', 'web')`)),
    part(env, "jobs", listing(`${kind} = 'project'`, `${ev("$.source")} = 'superteam'`)),
    // A major's observed_at is its release time only when the stored version is the major's own X.0.0 and npm gave
    // its publish time; otherwise it is when we noticed the major, which can be long after its release. Only releases
    // with a known time are listed, so none is shown as newer than it is (Codex discover r1 F2).
    part(env, "sdk", {
      where: `type = 'sdk_major' AND observed_at > ?1`,
      extra: `${ev("$.source")} = 'npm' AND ${ev("$.version")} = (${ev("$.major")} || '.0.0') AND ${ev("$.publishedAt")} = observed_at`,
      order: "observed_at DESC, id",
      args: [iso(t - 30 * DAY)],
    }),
  ]);
  return { now: now.toISOString(), opportunities, jobs, sdk };
}
