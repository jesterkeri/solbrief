import { rowToEvent } from "./store";
import type { Env, Event } from "./types";

// GET /discover: the stored Superteam listings and SDK releases the Discover tab lists, no personal profile.
//   opportunities  open bounties and hackathons (listingType is not "project")
//   jobs           open Superteam projects (a project is a job: evidence.listingType "project")
//   sdk            major releases of the watched packages, last 30 days
// "Open" is the brief's rule: the deadline is still ahead, or there is none and it was found in the last 14 days.
// Soonest deadline first for listings, newest first for releases. Each list is capped, in its own query.
export const DISCOVER_LIMIT = 10;
const DAY = 86_400_000;

export type Discover = { now: string; opportunities: Event[]; jobs: Event[]; sdk: Event[] };

export async function loadDiscover(env: Env, now: Date): Promise<Discover> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = now.getTime();
  // json_valid guards a row whose evidence is not JSON; such a row has no listing type and is a bounty by default.
  const kind = `CASE WHEN json_valid(evidence) THEN json_extract(evidence, '$.listingType') END`;
  // Rows whose stored JSON cannot be read are left out before the limit, so they never take a readable row's place
  // (adversary r1). rowToEvent parses subject, evidence and, when set, requirements. The app drops an event whose
  // subject or evidence is valid JSON but not an object, so those are left out here too (adversary r2). The CASE
  // keeps json_type away from malformed JSON, where it would raise an error.
  const isObject = (col: string) => `(CASE WHEN json_valid(${col}) THEN json_type(${col}) END) = 'object'`;
  const readable = `${isObject("subject")} AND ${isObject("evidence")} AND (requirements IS NULL OR requirements = '' OR json_valid(requirements))`;
  const open = `type = 'opportunity' AND ((deadline IS NULL AND observed_at > ?2) OR deadline > ?1) AND ${readable}`;
  const listings = (cond: string) =>
    env.DB.prepare(
      `SELECT * FROM events WHERE ${open} AND ${cond}
       ORDER BY deadline IS NULL, deadline ASC, observed_at DESC, id LIMIT ?3`,
    ).bind(iso(t), iso(t - 14 * DAY), DISCOVER_LIMIT);
  const [ops, jobs, sdk] = await env.DB.batch([
    listings(`COALESCE(${kind}, '') != 'project'`),
    listings(`${kind} = 'project'`),
    env.DB.prepare(`SELECT * FROM events WHERE type = 'sdk_major' AND observed_at > ?1 AND ${readable} ORDER BY observed_at DESC, id LIMIT ?2`)
      .bind(iso(t - 30 * DAY), DISCOVER_LIMIT),
  ]);
  // A backstop: a row that still fails to read is left out, so one bad row never blanks the whole tab.
  const events = (r: { results: unknown[] }) => r.results.flatMap((x) => {
    try { return [rowToEvent(x as Record<string, unknown>)]; } catch { return []; }
  });
  return { now: now.toISOString(), opportunities: events(ops!), jobs: events(jobs!), sdk: events(sdk!) };
}
