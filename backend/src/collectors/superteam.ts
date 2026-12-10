import { boundedJson } from "../http";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined } from "../values";

// earn.superteam.fun/api/listings answers 308 -> superteam.fun/api/listings (checked 2026-12-10), so use the canonical host.
const BASE = "https://superteam.fun/api/listings";
// Workers Free: 50 subrequests per invocation, D1 calls included. Fixed cost per run is about 10
// (list, chunked id and skip lookups, 3 batches, collector_runs), so up to 35 detail fetches fit.
const MAX_DETAILS_PER_RUN = 35;
// D1 allows 100 bound parameters per query; chunk IN lists well under that.
const IN_CHUNK = 90;
const SKIP_HOURS = { private: 24, failed: 3 } as const;
const OPTS = { maxBytes: 512 * 1024, timeoutMs: 8000 };

type ListItem = { slug: string; type: string; status: string; deadline?: string | null; token?: string; rewardAmount?: number | null };

export function parseList(json: unknown): ListItem[] {
  if (!Array.isArray(json)) throw new Error("unexpected superteam list");
  return json.filter((x): x is ListItem => !!x && typeof x.slug === "string" && /^[a-z0-9-]{1,200}$/.test(x.slug) && x.status === "OPEN");
}

function skillsOf(skills: unknown): string[] {
  const set = new Set<string>();
  if (Array.isArray(skills)) for (const s of skills) {
    if (typeof s?.skills === "string") set.add(s.skills);
    if (Array.isArray(s?.subskills)) for (const sub of s.subskills) if (typeof sub === "string") set.add(sub);
  }
  return [...set];
}

export async function toEvent(detail: Record<string, unknown>): Promise<Event> {
  const slug = String(detail.slug);
  const region = typeof detail.region === "string" && detail.region.trim() ? detail.region.trim() : "not specified";
  const req = typeof detail.requirements === "string" && detail.requirements.trim() ? detail.requirements.trim().slice(0, 1000) : "not specified";
  const published = typeof detail.publishedAt === "string" ? new Date(detail.publishedAt) : null;
  const e: Event = {
    id: await eventId("bt", slug),
    type: "bounty",
    observedAt: (published && !Number.isNaN(published.getTime()) ? published : new Date()).toISOString(),
    subject: { listingSlug: slug },
    evidence: {
      source: "superteam",
      url: `https://superteam.fun/earn/listing/${slug}`,
      ...(detail.type === "bounty" || detail.type === "project" ? { listingType: detail.type } : {}),
      ...(typeof detail.token === "string" ? { rewardToken: detail.token } : {}),
      ...(typeof detail.rewardAmount === "number" ? { rewardAmount: detail.rewardAmount } : {}),
    },
    requirements: { skills: skillsOf(detail.skills), region: [region], eligibility: req },
  };
  const deadline = isoOrUndefined(detail.deadline);
  if (deadline) e.deadline = deadline;
  return e;
}

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export async function collectSuperteam(env: Env): Promise<number> {
  const list = parseList(await boundedJson(BASE, OPTS));
  const ids = await Promise.all(list.map((l) => eventId("bt", l.slug)));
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
  const upd = env.DB.prepare(`UPDATE events SET deadline = ?1 WHERE id = ?2 AND type = 'bounty'`);
  const updates = list.flatMap((l, i) => {
    const d = known.has(ids[i]!) ? isoOrUndefined(l.deadline) : undefined;
    return d ? [upd.bind(d, ids[i])] : [];
  });
  if (updates.length) await env.DB.batch(updates);

  const events: Event[] = [];
  const skips: { slug: string; reason: keyof typeof SKIP_HOURS }[] = [];
  const fresh = list.filter((l, i) => !known.has(ids[i]!) && !skipped.has(l.slug)).slice(0, MAX_DETAILS_PER_RUN);
  for (const l of fresh) {
    try {
      const d = await boundedJson(`${BASE}/details/${l.slug}`, OPTS);
      if (!d || typeof d !== "object") skips.push({ slug: l.slug, reason: "failed" });
      else if ((d as { isPrivate?: boolean }).isPrivate) skips.push({ slug: l.slug, reason: "private" });
      else events.push(await toEvent(d as Record<string, unknown>));
    } catch (e) {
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
  return insertEvents(env, events);
}
