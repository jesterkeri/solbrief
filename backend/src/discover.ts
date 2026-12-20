import { WATCHED_PACKAGES } from "./config";
import { rowToEvent } from "./store";
import type { Env, Event } from "./types";

// GET /discover: the stored Superteam listings and SDK releases the Discover tab lists, no personal profile.
//   opportunities  open bounties and hackathons: Superteam's, and the verified ones found on the web
//   jobs           open Superteam projects (a project is a job: evidence.listingType "project")
//   sdk            each newly found major of a watched package, as the exact version the collector saw, when npm says
//                  that version was published in the last 30 days (newest publish first); without npm's date it
//                  stays in the brief only
// "Open" means the deadline is still ahead, or there is none and we first found the listing in the last 14 days
// (created_at: a listing published long ago but found today is new to us; Codex discover r1 F3).
// Soonest deadline first for listings, newest first for releases. Each list is capped, in its own query.
//
// Each list is read on its own (Codex discover r1 F4): a list whose read fails, or whose rows are all unreadable, is
// null, which the app shows as that section's error, never as "nothing open" (F1). The other lists still come back.
export const DISCOVER_LIMIT = 10;
const DAY = 86_400_000;

export type ListKey = "opportunities" | "jobs" | "sdk";
// `partial` names the lists that left out a row belonging to them because it could not be read: the app reads such a
// list again sooner, so the row shows once it is mended (Codex discover r4, 2).
export type Discover = { now: string; opportunities: Event[] | null; jobs: Event[] | null; sdk: Event[] | null; partial: ListKey[] };

// A JSON field of evidence, or NULL when evidence is not JSON (json_extract raises an error on malformed JSON).
const ev = (path: string) => `(CASE WHEN json_valid(evidence) THEN json_extract(evidence, '${path}') END)`;
const sub = (path: string) => `(CASE WHEN json_valid(subject) THEN json_extract(subject, '${path}') END)`;
// An exact ISO time as the collectors write it (toISOString): anything else is not a time to compare (Codex r2 N4).
// SQLite keeps an hour of 24 ("T24:30") that JavaScript rejects, so the hour is checked too (Codex discover r3, 6).
const isIso = (x: string) =>
  `(typeof(${x}) = 'text' AND strftime('%Y-%m-%dT%H:%M:%fZ', ${x}) = ${x} AND substr(${x}, 12, 2) < '24')`;
// Text with something in it besides the white space JavaScript's trim() removes, so the Worker and the app agree on
// what is blank (adversary discover r14).
const BLANK = "char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)";
const filled = (x: string) => `(typeof(${x}) = 'text' AND trim(${x}, ${BLANK}) != '')`;
// A member of evidence that is a JSON string, not an array or object (json_extract returns those as text too, and the
// app reads only strings; adversary discover r15).
const isText = (path: string) => `(CASE WHEN json_valid(evidence) THEN json_type(evidence, '${path}') END) IS 'text'`;
const filledText = (path: string) => `(${isText(path)} AND ${filled(ev(path))})`;
// SQLite reads the first of two same-named members, JavaScript the last: such an object has no single meaning, so it
// is not readable (Codex r2 N3).
const oneEach = (col: string) =>
  `NOT EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(${col}) THEN ${col} ELSE '{}' END) GROUP BY key HAVING COUNT(*) > 1)`;
// v is "<major>.<minor>.<patch>", three whole numbers, and its first is major, a whole number. Every byte of v is
// counted (length and GLOB stop at a NUL inside), and major must be a JSON integer: json_extract gives true as 1
// (Codex discover r4, 5).
const version = (v: string, major: string, majorType: string) => `(typeof(${v}) = 'text' AND ${majorType} IS 'integer'
  AND typeof(${major}) = 'integer' AND length(CAST(${v} AS BLOB)) = length(${v})
  AND ${v} NOT GLOB '*[^0-9.]*' AND ${v} NOT GLOB '*..*' AND ${v} NOT GLOB '.*' AND ${v} NOT GLOB '*.'
  AND length(${v}) - length(replace(${v}, '.', '')) = 2 AND substr(${v}, 1, length(${major}) + 1) = ${major} || '.')`;
// An https link whose authority a browser can open: a host of dot-separated labels of letters, digits and inner
// hyphens, and at most a port of 1 to 65535 (Codex discover r5, 1: "https://example.invalid:bogus/path" passed the
// host-only GLOB and took a slot). The authority ends at the first /, ? or #. Host and port are ASCII: their bytes
// are counted too, so a NUL or a non-ASCII letter inside makes them unequal. The app's httpsLink is the same rule.
const httpsUrl = (u: string) => {
  const rest = `substr(${u}, 9)`;
  const a1 = `substr(${rest}, 1, instr(${rest} || '/', '/') - 1)`;
  const a2 = `substr(${a1}, 1, instr(${a1} || '?', '?') - 1)`;
  const auth = `substr(${a2}, 1, instr(${a2} || '#', '#') - 1)`;
  const colon = `instr(${auth}, ':')`;
  const host = `(CASE WHEN ${colon} > 0 THEN substr(${auth}, 1, ${colon} - 1) ELSE ${auth} END)`;
  const port = `(CASE WHEN ${colon} > 0 THEN substr(${auth}, ${colon} + 1) END)`;
  const dotted = `('.' || ${host} || '.')`;
  // substr and friends stop at a NUL, so a NUL anywhere in the link (which the app refuses) refuses it here first,
  // counted on its bytes (adversary discover r21).
  return `(typeof(${u}) = 'text' AND instr(CAST(${u} AS BLOB), x'00') = 0 AND substr(${u}, 1, 8) = 'https://'
    AND ${host} != '' AND length(CAST(${host} AS BLOB)) = length(${host}) AND ${host} NOT GLOB '*[^A-Za-z0-9.-]*'
    AND ${dotted} NOT GLOB '*..*' AND ${dotted} NOT GLOB '*.-*' AND ${dotted} NOT GLOB '*-.*'
    AND (${port} IS NULL OR (length(CAST(${port} AS BLOB)) BETWEEN 1 AND 5 AND length(CAST(${port} AS BLOB)) = length(${port})
      AND ${port} NOT GLOB '*[^0-9]*' AND CAST(${port} AS INTEGER) BETWEEN 1 AND 65535)))`;
};
const isObject = (col: string) => `(CASE WHEN json_valid(${col}) THEN json_type(${col}) END) IS 'object'`;
// A row the app can read and draw: text identity and times, object subject and evidence, readable requirements.
// rowToEvent parses subject, evidence and, when set, requirements; the app drops an event whose id, type or time is
// not text, or whose subject or evidence is not an object. Checked here, before the limit, so such a row never takes
// a readable row's place (adversary r1, r2; Codex discover r1 F5).
// IS, not =, so a NULL (malformed JSON) is false, never NULL: NOT VALID must be true for such a row.
// The id must be one the event page can open (GET /events?id= takes [A-Za-z0-9_-]{1,64}; Codex r2 N3). length and
// GLOB stop at a NUL inside the text, so the id's bytes are counted too: they match its characters only when it has
// no NUL (Codex discover r3, 5).
const VALID = [
  `typeof(id) = 'text'`,
  `length(id) BETWEEN 1 AND 64 AND id NOT GLOB '*[^A-Za-z0-9_-]*' AND length(CAST(id AS BLOB)) = length(id)`,
  `typeof(observed_at) = 'text'`,
  `(deadline IS NULL OR ${isIso("deadline")})`,
  isObject("subject"),
  isObject("evidence"),
  oneEach("subject"),
  oneEach("evidence"),
  `(requirements IS NULL OR requirements = '' OR json_valid(requirements))`,
].join(" AND ");

// where: the row's place in the list by its columns and its kind; member: what else makes the row belong to the list;
// readable: what a row that belongs must also have for the app to draw it; valid: what makes any row readable (VALID
// unless said). A row that belongs but lacks what the app needs is unreadable, so a list of only such rows is an
// error, never "nothing open" (adversary discover r14).
type Part = { where: string; member: string; readable: string; order: string; args: unknown[]; valid?: string };

// Rows for one list, and how many rows that list should have had (the listed ones, plus every unreadable row that
// belongs to it). Rows came back for none of them: the list is unreadable (null). Some of them unreadable: partial.
type Read = { rows: Event[] | null; partial: boolean };
async function part(env: Env, name: string, p: Part): Promise<Read> {
  try {
    const n = p.args.length;
    const valid = p.valid ?? VALID;
    const [rows, count] = await env.DB.batch([
      env.DB.prepare(
        `SELECT * FROM events WHERE ${p.where} AND ${valid} AND ${p.member} AND ${p.readable} ORDER BY ${p.order} LIMIT ?${n + 1}`,
      ).bind(...p.args, DISCOVER_LIMIT),
      // IS 1: a member test that is NULL (a field missing) does not count the row, as before.
      // bad: the rows that belong but cannot be listed.
      env.DB.prepare(`SELECT COUNT(*) AS n,
          SUM(CASE WHEN (${valid}) AND (${p.member}) IS 1 AND (${p.readable}) IS 1 THEN 0 ELSE 1 END) AS bad
        FROM events WHERE ${p.where} AND (NOT (${valid}) OR (${p.member}) IS 1)`)
        .bind(...p.args),
    ]);
    // A backstop: a row that still fails to read is left out.
    const read = rows!.results.flatMap((x) => {
      try { return [rowToEvent(x as Record<string, unknown>)]; } catch { return []; }
    });
    const c = count!.results[0] as { n?: unknown; bad?: unknown } | undefined;
    const wanted = Number(c?.n ?? 0);
    if (wanted > 0 && read.length === 0) return { rows: null, partial: false };
    return { rows: read, partial: Number(c?.bad ?? 0) > 0 || read.length < rows!.results.length };
  } catch (e) {
    console.error(`[discover] ${name} failed: ${(e as Error)?.name}`);
    return { rows: null, partial: false };
  }
}

export async function loadDiscover(env: Env, now: Date): Promise<Discover> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = now.getTime();
  // The kind the evidence gives ('' for none), or NULL when the evidence cannot be read.
  const said = `(CASE WHEN ${isObject("evidence")} THEN COALESCE(${ev("$.listingType")}, '') END)`;
  // A row's kind: the one stored with it (the kind column, set when it was stored), else what its evidence says. A row
  // whose evidence is damaged later keeps its stored kind, so it counts against its own list only (Codex discover r3,
  // 4). A row with neither may be a job or a bounty, so it counts against both (Codex r2 N1), and neither section
  // says "nothing open" while one of its rows cannot be read.
  const kind = `COALESCE(kind, ${said})`;
  const open = `type = 'opportunity' AND ((deadline IS NULL AND COALESCE(created_at, observed_at) > ?2) OR deadline > ?1)`;
  const listing = (isKind: string, member: string, readable: string): Part => ({
    where: `${open} AND (${kind} IS NULL OR ${isKind})`,
    // Evidence that now names another kind than the stored one is not readable as either.
    valid: `${VALID} AND (kind IS NULL OR kind IS ${said})`,
    member,
    readable,
    order: "deadline IS NULL, deadline ASC, observed_at DESC, id",
    args: [iso(t), iso(t - 14 * DAY)],
  });
  const [opportunities, jobs, sdk] = await Promise.all([
    // Each source as its writer stores it (Codex r2 N5): a Superteam listing has a known type and a title (the app
    // draws no listing without one: adversary discover r16); a web find
    // has the verifier's https link with a host a browser can open (Codex discover r4, 3; r5, 1), title, the page's own words for the deadline, who found it, each with text in it,
    // and that deadline (Codex discover r3, 8).
    part(env, "opportunities", listing(`${kind} != 'project'`, `${kind} IN ('bounty', 'hackathon')`, `(
      (${ev("$.source")} = 'superteam' AND ${filledText("$.title")})
      OR (${ev("$.source")} = 'web' AND ${isText("$.url")} AND ${httpsUrl(ev("$.url"))}
        AND ${filledText("$.title")} AND ${filledText("$.deadlineQuote")} AND ${filledText("$.foundBy")}
        AND deadline IS NOT NULL))`)),
    // A project from another known source (a web find) is not a job at all; one whose source is lost may be.
    part(env, "jobs", listing(`${kind} = 'project'`, `${kind} = 'project' AND ${ev("$.source")} IS NOT 'web'`, `(${ev("$.source")} = 'superteam' AND ${filledText("$.title")})`)),
    // observed_at can be when we noticed the major, long after its release (Codex discover r1 F2), so the window and
    // the order use npm's publish time of the stored version. That time is never after we noticed it, so a listed row
    // always has observed_at in the window too, and the window on observed_at alone finds every candidate.
    // A publishedAt that is not the collector's exact ISO form is an unknown date, so the row stays out (r9).
    // Published by now: a time ahead of the clock is not a release yet (Codex discover r3, 7). The version is three
    // whole numbers, the first its stored major, a whole number too (a major of "%" matched any version with LIKE).
    part(env, "sdk", {
      where: `type = 'sdk_major' AND observed_at > ?1`,
      // Only a watched package (Codex r2 N5). A release without npm's date stays in the brief only, so it does not
      // belong to this list and is not counted against it. One with a date in the window belongs: a version that
      // cannot be read makes it unreadable, so a list of only such releases is an error, never empty (Codex
      // discover r4, 4).
      readable: version(ev("$.version"), ev("$.major"), `(CASE WHEN json_valid(evidence) THEN json_type(evidence, '$.major') END)`),
      member: `${ev("$.source")} = 'npm' AND ${sub("$.pkg")} IN (${WATCHED_PACKAGES.map((p) => `'${p}'`).join(", ")})
        AND ${isIso(ev("$.publishedAt"))} AND ${ev("$.publishedAt")} > ?1 AND ${ev("$.publishedAt")} <= ?2`,
      order: `${ev("$.publishedAt")} DESC, id`,
      args: [iso(t - 30 * DAY), iso(t)],
    }),
  ]);
  const lists = { opportunities, jobs, sdk };
  return {
    now: now.toISOString(),
    opportunities: opportunities.rows,
    jobs: jobs.rows,
    sdk: sdk.rows,
    partial: (Object.keys(lists) as ListKey[]).filter((k) => lists[k].partial),
  };
}
