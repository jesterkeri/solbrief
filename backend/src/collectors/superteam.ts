import { boundedJson, UpstreamError } from "../http";
import { PartialRunError } from "../runner";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { cutText, isoOrUndefined, numberOrUndefined } from "../values";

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
// What one answer can bring in is bounded, so a huge list (any length fits the 512 KB cap) never pushes
// the run past the subrequest budget or a page's excludeIds[] past a sane URL (adversary rk45): at most
// LIVE_TAKE items from each /live page (what was asked for), and the first MAX_HACKATHONS hackathons that
// are valid, open and not repeated (counted after that filter, so junk entries take no place; adversary
// rk47c). The two lookups take every id as one JSON value, so their cost does not grow with the list.
// Details go to listings not yet stored, so every listing within these bounds is stored over later runs.
// Stated limit: a hackathon past the first MAX_HACKATHONS valid ones is not seen.
const MAX_HACKATHONS = 500;
// excludeIds[] is /live's only pagination, so an item whose id is not excluded comes back on every later
// page, and a full page of them hides every listing behind it (adversary rk60c: 65-character ids). Any
// string id is excluded whose URL-encoded form fits MAX_EXCLUDE_ID_BYTES; at most (MAX_LIST_PAGES - 1) *
// LIVE_TAKE = 100 go into one URL, each costing its bytes plus "excludeIds%5B%5D=&" (18), so the
// longest page URL stays under the 16 KB a Workers fetch accepts (adversary rk46). Stated limit: an
// item whose id is longer, or not a string, is kept but not excluded; a full page of such items still
// hides what is behind it. Real Superteam ids are 36-character UUIDs.
const MAX_EXCLUDE_ID_BYTES = 128;
const excludable = (id: unknown): id is string =>
  typeof id === "string" && id.length > 0 && new URLSearchParams({ v: id }).toString().length - 2 <= MAX_EXCLUDE_ID_BYTES;
// Workers Free: 50 subrequests per invocation, D1 calls included. Fixed cost per run: the list pages,
// two lookups, 3 batches and the collector_runs write. Detail fetches get the rest,
// keeping a margin of 4, capped at 35.
const SUBREQUEST_BUDGET = 50;
const MAX_DETAILS_PER_RUN = 35;
const SKIP_HOURS = { private: 24, failed: 3 } as const;
const OPTS = { maxBytes: 512 * 1024, timeoutMs: 8000 };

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
    // A blank name is not a skill (adversary rk15 suspicion: it read "matches your skills: .").
    // Outer whitespace is not part of a name (rk16: "Rust " printed with its space).
    if (typeof s?.skills === "string" && s.skills.trim()) set.add(s.skills.trim());
    if (Array.isArray(s?.subskills)) for (const sub of s.subskills) if (typeof sub === "string" && sub.trim()) set.add(sub.trim());
  }
  return [...set];
}

const SLUG_RE = /^[a-z0-9-]{1,200}$/;

// What the listing states about who may apply or what applicants must provide. Superteam's
// `requirements` is free text; its `eligibility` array holds the application's questions, each marked
// (optional) when the listing says so: worded "asks", never "must", since a question may be optional
// (adversary rk12). Undefined when the listing states neither: no stand-in text a reader could take for
// the listing's own (adversary rk14).
function eligibilityOf(detail: Record<string, unknown>): string | undefined {
  // Requirements that cannot be stored (not one whole character fits) fall through to the questions (adversary rk23).
  const req = typeof detail.requirements === "string" ? cutText(detail.requirements.trim(), 1000) : "";
  if (req) return req;
  // Questions are cut only until 11 usable ones are found (10 shown, the 11th only marks that more were
  // left out), so a detail with thousands of questions costs no more than one with 11 (adversary rk47).
  const qs: string[] = [];
  for (const q of Array.isArray(detail.eligibility) ? detail.eligibility : []) {
    if (qs.length > 10) break;
    if (typeof q?.question !== "string" || !q.question.trim()) continue;
    // The "(optional)" mark counts toward the 200 (adversary rk17 suspicion).
    const t = q.optional === true ? cutText(q.question.trim(), 189) + " (optional)" : cutText(q.question.trim(), 200);
    if (t && t !== " (optional)") qs.push(t);
  }
  // At most 10 questions; more are marked as left out.
  const shown = qs.length > 10 ? [...qs.slice(0, 10), "\u2026"] : qs;
  return qs.length ? `The application asks: ${shown.join("; ")}` : undefined;
}

// `listSlug` is the slug from the listings index (validated in parseList). Identity and URL come
// from it, never from the detail body, so a detail response cannot redirect or merge events.
// Sponsor as Superteam reports it. superteamChapter is true only for a verified sponsor linked to a
// Superteam chapter (e.g. Superteam Vietnam, Superteam UK): a structural flag set by Superteam, not a
// name match, since any sponsor can call itself "Superteam ...".
export function sponsorOf(raw: unknown): { sponsor?: string; sponsorVerified?: boolean; superteamChapter?: boolean } {
  if (!raw || typeof raw !== "object") return {};
  const s = raw as { name?: unknown; isVerified?: unknown; chapter?: unknown };
  const name = typeof s.name === "string" && s.name.trim() ? cutText(s.name.trim(), 100) || undefined : undefined;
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
      ...(typeof detail.title === "string" && cutText(detail.title.trim(), 200) ? { title: cutText(detail.title.trim(), 200) } : {}),
      ...sponsorOf(detail.sponsor ?? listSponsor),
      ...(detail.type === "bounty" || detail.type === "project" || detail.type === "hackathon" ? { listingType: detail.type } : {}),
      ...(typeof detail.token === "string" ? { rewardToken: detail.token } : {}),
      ...(typeof detail.rewardAmount === "number" && numberOrUndefined(detail.rewardAmount) !== undefined ? { rewardAmount: detail.rewardAmount } : {}),
    },
    requirements: { skills: skillsOf(detail.skills), ...(region ? { region: [region] } : {}), ...(req ? { eligibility: req } : {}) },
  };
  const deadline = isoOrUndefined(detail.deadline, "deadline");
  if (deadline) e.deadline = deadline;
  return e;
}

export async function collectSuperteam(env: Env): Promise<number> {
  // Page with excludeIds[] until a page is short or adds nothing new (max 3 pages).
  const raw: unknown[] = [];
  const seenIds: string[] = [];
  // A list call that fails after the first page costs only what it would have added: the listings
  // already read are still processed and stored, then the run reports the failure (adversary rk46).
  const listFailures: string[] = [];
  let pages = 0;
  for (; pages < MAX_LIST_PAGES; ) {
    const qs = new URLSearchParams({ take: String(LIVE_TAKE), deadline: new Date().toISOString() });
    for (const id of seenIds) qs.append("excludeIds[]", id);
    let page: unknown;
    try {
      page = await boundedJson(`${LIVE}?${qs}`, OPTS);
    } catch (e) {
      if (pages === 0) throw e;
      pages++;
      listFailures.push(`page ${pages}: ${e instanceof UpstreamError ? e.message : "internal error"}`);
      break;
    }
    pages++;
    if (!Array.isArray(page)) {
      if (pages === 1) throw new Error("unexpected superteam list");
      listFailures.push(`page ${pages}: unexpected superteam list`);
      break;
    }
    // Items are deduped by slug in parseList; ids are only used to exclude already-seen rows. Only an id
    // that is excludable (see MAX_EXCLUDE_ID_BYTES) goes into excludeIds[], so no id can make the next
    // page's URL unfetchable (adversary rk46); an item with another id is still kept, and a repeat of it
    // is dropped by its slug.
    const fresh = page.slice(0, LIVE_TAKE).filter((x) => !(typeof x?.id === "string" && seenIds.includes(x.id)));
    raw.push(...fresh);
    for (const x of fresh) if (excludable(x?.id)) seenIds.push(x.id);
    if (page.length < LIVE_TAKE || fresh.length === 0) break;
  }
  let hackathons: unknown;
  try {
    hackathons = await boundedJson(HACKATHONS, OPTS);
  } catch (e) {
    listFailures.push(`hackathons: ${e instanceof UpstreamError ? e.message : "internal error"}`);
  }
  pages++;
  if (hackathons !== undefined && !Array.isArray(hackathons)) listFailures.push("hackathons: unexpected superteam hackathon list");
  if (Array.isArray(hackathons)) for (const h of parseList(hackathons).slice(0, MAX_HACKATHONS)) raw.push(h);
  const list = parseList(raw);
  // Upstream answered with listings but none were usable (e.g. a renamed field): a failure, not "0 new".
  if (raw.length > 0 && list.length === 0) throw new Error("no usable superteam listings");
  const ids = await Promise.all(list.map((l) => eventId("op", l.slug)));
  // One clock reading for the run: skips are read and written against it.
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const known = new Set<string>();
  const skipped = new Set<string>();
  // Listings tried before whose retry time has come, with that time: they go after listings never tried.
  const tried = new Map<string, string>();
  if (list.length) {
    const rows = await env.DB.prepare(`SELECT id FROM events WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all<{ id: string }>();
    for (const r of rows.results) known.add(r.id);
    const sk = await env.DB.prepare(`SELECT slug, reason, retry_after FROM listing_skips WHERE slug IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify(list.map((l) => l.slug))).all<{ slug: string; reason: string; retry_after: string }>();
    for (const r of sk.results) {
      if (typeof r.slug !== "string") continue;
      // A retry time further ahead than its reason allows was written by a run whose clock was ahead: it
      // is due now, so a listing is never hidden past its skip period by one wrong clock (adversary rk53).
      const hrs = Object.hasOwn(SKIP_HOURS, r.reason) ? SKIP_HOURS[r.reason as keyof typeof SKIP_HOURS] : 0;
      const latest = new Date(nowMs + hrs * 3600_000).toISOString();
      if (typeof r.retry_after === "string" && r.retry_after > nowIso && r.retry_after <= latest) skipped.add(r.slug);
      // A due skip queues by its retry time. One further ahead than its reason allows has no knowable due
      // time: it queues first among retries (as one with no time does), so it is tried once and stamped
      // honestly, never left behind every honest retry (adversary rk54c).
      else tried.set(r.slug, typeof r.retry_after === "string" && r.retry_after <= nowIso ? r.retry_after : "");
    }
  }

  // Keep deadlines current for rows we already hold (the list carries the deadline). A deadline the list
  // removed (null) or moved more than 2 years ahead is stored as none, as a new listing's would be
  // (adversary rk55c). A missing field or one that is not a date at all leaves the row as it is, so one
  // garbled read never erases a real deadline; neither aborts the run.
  const upd = env.DB.prepare(`UPDATE events SET deadline = ?1 WHERE id = ?2 AND type = 'opportunity'`);
  const updates = list.flatMap((l, i) => {
    if (!known.has(ids[i]!)) return [];
    if (l.deadline === null) return [upd.bind(null, ids[i])];
    const d = isoOrUndefined(l.deadline, "deadline", nowMs);
    if (d) return [upd.bind(d, ids[i])];
    return isoOrUndefined(l.deadline, "deadline", Infinity) ? [upd.bind(null, ids[i])] : [];
  });
  if (updates.length) await env.DB.batch(updates);

  const events: Event[] = [];
  const skips: { slug: string; reason: keyof typeof SKIP_HOURS }[] = [];
  const lookups = list.length ? 2 : 0;
  const detailBudget = Math.max(0, Math.min(MAX_DETAILS_PER_RUN, SUBREQUEST_BUDGET - 4 - (pages + lookups + 3 + 1)));
  // Listings never tried come first (in list order), then ones tried before, oldest retry time first, so
  // listings whose details keep failing can never hold every slot ahead of healthy ones (adversary rk48c).
  const due = list.filter((l, i) => !known.has(ids[i]!) && !skipped.has(l.slug));
  const never = due.filter((l) => !tried.has(l.slug));
  const retry = due.filter((l) => tried.has(l.slug))
    .sort((a, b) => (tried.get(a.slug)! < tried.get(b.slug)! ? -1 : tried.get(a.slug)! > tried.get(b.slug)! ? 1 : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const fresh = [...never, ...retry].slice(0, detailBudget);
  for (const l of fresh) {
    try {
      const d = await boundedJson(`${BASE}/details/${l.slug}`, OPTS);
      if (!d || typeof d !== "object") skips.push({ slug: l.slug, reason: "failed" });
      // A 200 body that is not this listing (rate-limit JSON, {}, another listing) is not stored:
      // the row would be permanent, since known ids are never re-fetched.
      else if ((d as { slug?: unknown }).slug !== l.slug) skips.push({ slug: l.slug, reason: "failed" });
      else if ((d as { isPrivate?: boolean }).isPrivate) skips.push({ slug: l.slug, reason: "private" });
      // Closed between the list call and the detail call: not an open opportunity, retried later.
      else if (typeof (d as { status?: unknown }).status === "string" && (d as { status: string }).status !== "OPEN") skips.push({ slug: l.slug, reason: "failed" });
      // A detail with no title (or one the 200-unit cut empties, adversary discover r18) is not stored either: Discover cannot list a listing without one, and a stored row is
      // never fetched again, so it would stay untitled (Codex discover r4, 6). It is tried again later.
      else if (typeof (d as { title?: unknown }).title !== "string" || !cutText((d as { title: string }).title.trim(), 200)) skips.push({ slug: l.slug, reason: "failed" });
      // Likewise a detail that names no known kind: stored, it would stay kindless, since a known id only has its
      // deadline refreshed (Codex discover r5, 4). It is tried again later, when the detail may say.
      else if (!["bounty", "project", "hackathon"].includes((d as { type?: unknown }).type as string)) skips.push({ slug: l.slug, reason: "failed" });
      else events.push(await toEvent(d as Record<string, unknown>, l.slug, l.sponsor));
    } catch (e) {
      skips.push({ slug: l.slug, reason: "failed" });
      console.error(`[collector:superteam] detail failed: ${(e as Error).message}`);
    }
  }
  if (skips.length) {
    const ins = env.DB.prepare(
      `INSERT INTO listing_skips (slug, reason, retry_after) VALUES (?1,?2,?3) ON CONFLICT(slug) DO UPDATE SET reason=?2, retry_after=?3`,
    );
    await env.DB.batch(skips.map((k) => ins.bind(k.slug, k.reason, new Date(nowMs + SKIP_HOURS[k.reason] * 3600_000).toISOString())));
  }
  // Every detail we tried failed (skips are saved above, so they retry): report the run as failed.
  if (fresh.length > 0 && events.length === 0 && skips.every((k) => k.reason === "failed")) {
    throw new Error(`all ${fresh.length} superteam detail fetches failed`);
  }
  const stored = await insertEvents(env, events);
  // Recorded with what was stored and the reason (only upstream messages are named) (adversary rk48c).
  if (listFailures.length) throw new PartialRunError(stored, `superteam list partly failed (${stored} stored): ${listFailures.join("; ")}`);
  return stored;
}
