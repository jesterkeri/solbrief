import { boundedJson } from "../http";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";

// earn.superteam.fun/api/listings answers 308 -> superteam.fun/api/listings (checked 2026-12-10), so use the canonical host.
const BASE = "https://superteam.fun/api/listings";
const MAX_DETAILS_PER_RUN = 20; // Workers Free: 50 subrequests per invocation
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
      ...(typeof detail.token === "string" ? { rewardToken: detail.token } : {}),
      ...(typeof detail.rewardAmount === "number" ? { rewardAmount: detail.rewardAmount } : {}),
    },
    requirements: { skills: skillsOf(detail.skills), region: [region], eligibility: req },
  };
  if (typeof detail.deadline === "string") e.deadline = new Date(detail.deadline).toISOString();
  return e;
}

export async function collectSuperteam(env: Env): Promise<number> {
  const list = parseList(await boundedJson(BASE, OPTS));
  const ids = await Promise.all(list.map((l) => eventId("bt", l.slug)));
  const known = new Set<string>();
  if (ids.length) {
    const rows = await env.DB.prepare(`SELECT id FROM events WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<{ id: string }>();
    for (const r of rows.results) known.add(r.id);
  }
  // Keep deadlines current for rows we already hold (the list carries the deadline).
  const upd = env.DB.prepare(`UPDATE events SET deadline = ?1 WHERE id = ?2 AND type = 'bounty'`);
  const updates = list.flatMap((l, i) => (known.has(ids[i]!) && l.deadline ? [upd.bind(new Date(l.deadline).toISOString(), ids[i])] : []));
  if (updates.length) await env.DB.batch(updates);

  const events: Event[] = [];
  const fresh = list.filter((_, i) => !known.has(ids[i]!)).slice(0, MAX_DETAILS_PER_RUN);
  for (const l of fresh) {
    try {
      const d = await boundedJson(`${BASE}/details/${l.slug}`, OPTS);
      if (d && typeof d === "object" && !(d as { isPrivate?: boolean }).isPrivate) events.push(await toEvent(d as Record<string, unknown>));
    } catch (e) {
      console.error(`[collector:superteam] detail failed: ${(e as Error).message}`);
    }
  }
  return insertEvents(env, events);
}
