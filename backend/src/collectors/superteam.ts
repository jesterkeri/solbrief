import { boundedFetch, UpstreamError } from "../http";
import { PartialFailureError } from "../runner";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined, numberOrUndefined } from "../values";

// earn.superteam.fun/api/listings answers 308 -> superteam.fun/api/listings (checked 2026-12-10), so use the canonical host.
const BASE = "https://superteam.fun/api/listings";
// Open bounties AND projects: GET /api/listings/live (SuperteamDAO/earn src/pages/api/listings/live.ts).
// Params: take (max 50), deadline (full ISO; only listings closing at or after it), excludeIds[]
// (its only pagination: no skip or cursor). No `type` means bounty + project. robots.txt allows /api/.
const LIVE = `${BASE}/live`;
const LIVE_TAKE = 50;
// Open hackathon tracks: GET /api/hackathon?status=open&name=All (SuperteamDAO/earn
// src/app/api/hackathon/route.ts + features/hackathon/utils/query-builder.ts): published listings of
// type "hackathon" whose deadline is in the future or unset. Same item shape as /live. No paging.
const HACKATHONS = "https://superteam.fun/api/hackathon?status=open&name=All";
const MAX_LIST_PAGES = 3;
// Workers Free: 50 subrequests per invocation, D1 calls included. Fixed cost per run: the list pages,
// two lookups per IN chunk, 3 batches and the collector_runs write. Detail fetches get the rest,
// keeping a margin of 4, capped at 35.
const SUBREQUEST_BUDGET = 50;
const MAX_DETAILS_PER_RUN = 35;
// D1 allows 100 bound parameters per query; chunk IN lists well under that.
const IN_CHUNK = 90;
// closed: the detail shows a passed deadline or announced winners, though its status still says OPEN.
const SKIP_HOURS = { private: 24, failed: 3, closed: 24 * 7 } as const;
// Listings considered per run, so the IN lookups stay a fixed few subrequests whatever upstream sends.
const MAX_LISTINGS = 450;
// Bytes cost CPU (reading, decoding, JSON.parse: about 2.5 ms per 100 KB in Node, measured by
// test/superteam-cpu-incap.test.ts), and one run has 10 ms. Real bodies (2026-12-10 fixtures): a 50-row
// list page is about 42 KB, a detail 1 to 8 KB.
// Each body has a cap, and the whole run reads at most RUN_BYTES; details that do not fit wait for
// the next run. A list body over its cap fails the run (reported), never read in part.
const LIST_BYTES = 128 * 1024, DETAIL_BYTES = 64 * 1024, RUN_BYTES = 256 * 1024;
const TIMEOUT_MS = 8000;
const MAX_FAILED_IN_A_ROW = 3;

type ListItem = { slug: string; type: string; status: string; deadline?: string | null; token?: string; rewardAmount?: number | null; sponsor?: unknown };

export function parseList(json: unknown): ListItem[] {
  if (!Array.isArray(json)) throw new Error("unexpected superteam list");
  const seen = new Set<string>();
  return json.filter((x): x is ListItem => {
    if (!x || typeof x.slug !== "string" || !SLUG_RE.test(x.slug) || x.status !== "OPEN" || seen.has(x.slug)) return false;
    seen.add(x.slug); // a duplicated slug is one listing, not two detail fetches
    return true;
  });
}

function skillsOf(skills: unknown): string[] {
  const set = new Set<string>();
  if (Array.isArray(skills)) for (const s of skills) {
    if (typeof s?.skills === "string") set.add(s.skills);
    if (Array.isArray(s?.subskills)) for (const sub of s.subskills) if (typeof sub === "string") set.add(sub);
  }
  return [...set];
}

const SLUG_RE = /^[a-z0-9-]{1,200}$/;

// What the listing states about who may apply or what applicants must provide. Superteam's
// `requirements` is free text; its `eligibility` array holds the questions applicants must answer.
// "not specified" only when the listing states neither.
function eligibilityOf(detail: Record<string, unknown>): string {
  if (typeof detail.requirements === "string" && detail.requirements.trim()) return detail.requirements.trim().slice(0, 1000);
  const qs = Array.isArray(detail.eligibility)
    ? detail.eligibility.flatMap((q) => (typeof q?.question === "string" && q.question.trim() ? [q.question.trim().slice(0, 200)] : [])).slice(0, 10)
    : [];
  return qs.length ? `Applicants must answer: ${qs.join("; ")}` : "not specified";
}

// `listSlug` is the slug from the listings index (validated in parseList). Identity and URL come
// from it, never from the detail body, so a detail response cannot redirect or merge events.
// Sponsor as Superteam reports it. superteamChapter is true only for a verified sponsor linked to a
// Superteam chapter (e.g. Superteam Vietnam, Superteam UK): a structural flag set by Superteam, not a
// name match, since any sponsor can call itself "Superteam ...".
export function sponsorOf(raw: unknown): { sponsor?: string; sponsorVerified?: boolean; superteamChapter?: boolean } {
  if (!raw || typeof raw !== "object") return {};
  const s = raw as { name?: unknown; isVerified?: unknown; chapter?: unknown };
  const name = typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 100) : undefined;
  const verified = typeof s.isVerified === "boolean" ? s.isVerified : undefined;
  const chapterId = s.chapter && typeof s.chapter === "object" ? (s.chapter as { id?: unknown }).id : undefined;
  return {
    ...(name ? { sponsor: name } : {}),
    ...(verified !== undefined ? { sponsorVerified: verified } : {}),
    superteamChapter: verified === true && typeof chapterId === "string" && chapterId.length > 0,
  };
}

export async function toEvent(detail: Record<string, unknown>, listSlug?: string, listSponsor?: unknown): Promise<Event> {
  const slug = listSlug ?? detail.slug;
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) throw new Error("listing has no valid slug");
  // Region is matched against the user's region, so an absent region stays absent (not a sentinel string).
  const region = typeof detail.region === "string" && detail.region.trim() ? detail.region.trim() : undefined;
  const req = eligibilityOf(detail);
  const published = isoOrUndefined(detail.publishedAt);
  const e: Event = {
    id: await eventId("op", slug),
    type: "opportunity", // Superteam bounties, projects and hackathon tracks; evidence.listingType says which
    // Original publish time when the listing gives a real one; otherwise when we first saw it.
    observedAt: published ?? new Date().toISOString(),
    subject: { listingSlug: slug },
    evidence: {
      source: "superteam",
      url: `https://superteam.fun/earn/listing/${slug}`,
      ...(typeof detail.title === "string" && detail.title.trim() ? { title: detail.title.trim().slice(0, 200) } : {}),
      ...sponsorOf(detail.sponsor ?? listSponsor),
      ...(detail.type === "bounty" || detail.type === "project" || detail.type === "hackathon" ? { listingType: detail.type } : {}),
      ...(typeof detail.token === "string" ? { rewardToken: detail.token } : {}),
      ...(typeof detail.rewardAmount === "number" && numberOrUndefined(detail.rewardAmount) !== undefined ? { rewardAmount: detail.rewardAmount } : {}),
    },
    requirements: { skills: skillsOf(detail.skills), ...(region ? { region: [region] } : {}), eligibility: req },
  };
  const deadline = isoOrUndefined(detail.deadline, "deadline");
  if (deadline) e.deadline = deadline;
  return e;
}

// Superteam keeps some ended listings at status OPEN (a 2025 hackathon track with winners announced
// was still OPEN on 2026-12-10), so the deadline and the winners flag decide too.
function isClosed(d: Record<string, unknown>, nowMs: number): boolean {
  if (d.isWinnersAnnounced === true) return true;
  // Read the deadline the way toEvent stores it (a string or a number), so an expired one is never stored.
  if (d.deadline === undefined || d.deadline === null) return false;
  // A deadline toEvent would not store (malformed, before 2000, far ahead) is not treated as "no
  // deadline": the listing is skipped (fail closed), so an expired one can never be stored deadline-less.
  const iso = isoOrUndefined(d.deadline, "deadline");
  return !iso || Date.parse(iso) <= nowMs;
}

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

const MAX_HACKATHONS = 200;

export async function collectSuperteam(env: Env): Promise<number> {
  let left = RUN_BYTES;
  const read = async (url: string, cap: number) => {
    let got: { text: string; bytes: number };
    try {
      got = await boundedFetch(url, { maxBytes: Math.min(cap, left), timeoutMs: TIMEOUT_MS });
    } catch (e) {
      if (e instanceof UpstreamError) left -= e.bytes; // a failed read still spent what it read
      throw e;
    }
    const { text, bytes } = got;
    left -= bytes; // UTF-8 bytes as received, the unit of every cap
    try { return JSON.parse(text) as unknown; } catch { throw new UpstreamError("parse"); }
  };
  // Page with excludeIds[] until a page is short or adds nothing new (max 3 pages).
  const raw: unknown[] = [];
  const seenIds = new Set<string>();
  let pages = 0;
  for (; pages < MAX_LIST_PAGES; ) {
    const qs = new URLSearchParams({ take: String(LIVE_TAKE), deadline: new Date().toISOString() });
    for (const id of seenIds) qs.append("excludeIds[]", id);
    const page = await read(`${LIVE}?${qs}`, LIST_BYTES);
    pages++;
    if (!Array.isArray(page)) throw new Error("unexpected superteam list");
    // Items are deduped by slug in parseList; ids are only used to exclude already-seen rows. A page
    // holding more rows than asked for is read only up to what was asked (CPU stays bounded).
    const fresh = page.slice(0, LIVE_TAKE).filter((x) => !(typeof x?.id === "string" && seenIds.has(x.id)));
    raw.push(...fresh);
    for (const x of fresh) if (typeof x?.id === "string") seenIds.add(x.id);
    if (page.length < LIVE_TAKE || fresh.length === 0) break;
  }
  const hackathons = await read(HACKATHONS, LIST_BYTES);
  pages++;
  if (!Array.isArray(hackathons)) throw new Error("unexpected superteam hackathon list");
  raw.push(...hackathons.slice(0, MAX_HACKATHONS));
  const parsed = parseList(raw);
  // Upstream answered with listings but none were usable (e.g. a renamed field): a failure, not "0 new".
  if (raw.length > 0 && parsed.length === 0) throw new Error("no usable superteam listings");
  // A listing whose own deadline has passed is not open, whatever its status says.
  const nowMs = Date.now();
  const open = parsed.filter((l) => { const d = isoOrUndefined(l.deadline, "deadline"); return !d || Date.parse(d) > nowMs; });
  if (open.length > MAX_LISTINGS) console.error(`[collector:superteam] ${open.length} open listings, reading the first ${MAX_LISTINGS}`);
  const list = open.slice(0, MAX_LISTINGS);
  const ids = await Promise.all(list.map((l) => eventId("op", l.slug)));
  const nowIso = new Date().toISOString();

  const known = new Set<string>();
  for (const part of chunks(ids, IN_CHUNK)) {
    const rows = await env.DB.prepare(`SELECT id FROM events WHERE id IN (${part.map(() => "?").join(",")})`).bind(...part).all<{ id: string }>();
    for (const r of rows.results) known.add(r.id);
  }
  const skipped = new Set<string>();
  for (const part of chunks(list.map((l) => l.slug), IN_CHUNK)) {
    const rows = await env.DB.prepare(`SELECT slug FROM listing_skips WHERE slug IN (${part.map(() => "?").join(",")}) AND retry_after > ?`)
      .bind(...part, nowIso).all<{ slug: string }>();
    for (const r of rows.results) if (typeof r.slug === "string") skipped.add(r.slug);
  }

  // Keep deadlines current for rows we already hold (the list carries the deadline). A listing
  // whose deadline is not a real date is left as it is, and never aborts the run.
  const upd = env.DB.prepare(`UPDATE events SET deadline = ?1 WHERE id = ?2 AND type = 'opportunity'`);
  const updates = list.flatMap((l, i) => {
    const d = known.has(ids[i]!) ? isoOrUndefined(l.deadline, "deadline") : undefined;
    return d ? [upd.bind(d, ids[i])] : [];
  });
  if (updates.length) await env.DB.batch(updates);

  const events: Event[] = [];
  const skips: { slug: string; reason: keyof typeof SKIP_HOURS }[] = [];
  const lookups = 2 * Math.ceil(list.length / IN_CHUNK);
  const detailBudget = Math.max(0, Math.min(MAX_DETAILS_PER_RUN, SUBREQUEST_BUDGET - 4 - (pages + lookups + 3 + 1)));
  const fresh = list.filter((l, i) => !known.has(ids[i]!) && !skipped.has(l.slug)).slice(0, detailBudget);
  // Upstream failing three detail fetches in a row is broken for now: stop asking (each failure still
  // costs a subrequest and the bytes it read). The rest wait for the next run; this one is reported.
  let failedInARow = 0;
  for (const l of fresh) {
    if (failedInARow >= MAX_FAILED_IN_A_ROW) {
      console.error(`[collector:superteam] ${failedInARow} detail fetches failed in a row; remaining listings wait for the next run`);
      break;
    }
    if (left < DETAIL_BYTES) {
      console.error(`[collector:superteam] read budget reached; remaining listings wait for the next run`);
      break;
    }
    try {
      const d = await read(`${BASE}/details/${l.slug}`, DETAIL_BYTES);
      if (!d || typeof d !== "object") skips.push({ slug: l.slug, reason: "failed" });
      // A 200 body that is not this listing (rate-limit JSON, {}, another listing) is not stored:
      // the row would be permanent, since known ids are never re-fetched.
      else if ((d as { slug?: unknown }).slug !== l.slug) skips.push({ slug: l.slug, reason: "failed" });
      else if ((d as { isPrivate?: boolean }).isPrivate) skips.push({ slug: l.slug, reason: "private" });
      // Closed between the list call and the detail call, or a status that is present but not "OPEN"
      // (malformed included): not an open opportunity, retried later. A missing status relies on the
      // list, which only returns open listings.
      else if ("status" in (d as object) && (d as { status?: unknown }).status !== "OPEN") skips.push({ slug: l.slug, reason: "failed" });
      // Checked against the clock now, after the await: a listing can expire while details load.
      else if (isClosed(d as Record<string, unknown>, Date.now())) skips.push({ slug: l.slug, reason: "closed" });
      else events.push(await toEvent(d as Record<string, unknown>, l.slug, l.sponsor));
      failedInARow = 0;
    } catch (e) {
      failedInARow++;
      skips.push({ slug: l.slug, reason: "failed" });
      console.error(`[collector:superteam] detail failed: ${(e as Error).message}`);
    }
  }
  if (skips.length) {
    const ins = env.DB.prepare(
      `INSERT INTO listing_skips (slug, reason, retry_after) VALUES (?1,?2,?3) ON CONFLICT(slug) DO UPDATE SET reason=?2, retry_after=?3`,
    );
    await env.DB.batch(skips.map((k) => ins.bind(k.slug, k.reason, new Date(Date.now() + SKIP_HOURS[k.reason] * 3600_000).toISOString())));
  }
  // Nothing was stored and at least one detail fetch failed (skips are saved above, so they retry):
  // report the run as failed, even if other listings were skipped as closed or private.
  const failed = skips.filter((k) => k.reason === "failed").length;
  if (fresh.length > 0 && events.length === 0 && failed > 0) {
    throw new Error(`${failed} of ${fresh.length} superteam detail fetches failed and none was stored`);
  }
  // A listing can also expire between its detail fetch and the insert: check once more.
  const stillOpen = events.filter((e) => !e.deadline || Date.parse(e.deadline) > Date.now());
  const inserted = await insertEvents(env, stillOpen);
  // Some stored, some failed: stored rows are kept, but the run is recorded as failed with the count.
  if (failed > 0) throw new PartialFailureError(inserted, `${failed} of ${fresh.length} superteam detail fetches failed (${inserted} stored)`);
  return inserted;
}
