import { MAX_RUN_MS, parseToken, PHONES_PER_RUN } from "./devices";
import { UpstreamError } from "./http";
import { blockedBy, sendBatch, WINDOW_MS, EXPO_BATCH, type Sent } from "./push";
import type { Env, Event } from "./types";

// The new-version alert. A phone on an older APK learns of a new one only through a push: the 15 Dec app has no
// in-app updates, opens a tapped push's eventId as an event card (GET /events?id=), and that card's button opens the
// event's https link. It draws only four event types, so a release is served as an `sdk_major` card with no version
// ("New Sol Brief release", "Read the release notes"), linking to the release page.
//
// A release is a row of `releases` (migrations/0006_releases.sql), added by the operator with wrangler, never through
// an HTTP route. Each push run announces the newest release whose published_at <= now < until to every phone that
// registered before it was published and was not sent it yet, under the event alerts' delivery rules (push.ts): the
// send is recorded first and never retried, one alert per phone per 30 minutes, at most PHONES_PER_RUN phones a run.
// Limit: a phone that signed up again after the release (alerts turned off and on, a new push token) counts as new
// and is not told.

export const RELEASE_ID = /^rel_[A-Za-z0-9-]{1,60}$/;
export const RELEASE_PKG = "Sol Brief";
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,31}$/;
const MAX_URL = 300;

export type Release = { id: string; version: string; url: string; publishedAt: string; until: string };

// Times are compared as text in SQL, so only the one form every other table stores (toISOString) is accepted:
// "2026-12-21T17:00:00Z" would sort after "2026-12-21T17:00:00.500Z".
const iso = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && new Date(t).toISOString() === v ? v : null;
};

// A stored row, checked field by field; anything malformed is not a release (never served, never sent).
export function parseRelease(r: Record<string, unknown> | null | undefined): Release | null {
  if (!r) return null;
  const { id, version, url } = r;
  const publishedAt = iso(r.published_at), until = iso(r.until);
  if (typeof id !== "string" || !RELEASE_ID.test(id)) return null;
  if (typeof version !== "string" || !VERSION.test(version)) return null;
  if (typeof url !== "string" || url.length > MAX_URL || !/^https:\/\/[^\s/?#@]+\/[^\s]*$/i.test(url)) return null;
  try { if (new URL(url).protocol !== "https:") return null; } catch { return null; }
  if (!publishedAt || !until || Date.parse(publishedAt) >= Date.parse(until)) return null;
  return { id, version, url, publishedAt, until };
}

// The card GET /events?id= serves for a release: what the 15 Dec app and the current app both draw.
export function releaseEvent(r: Release): Event {
  return {
    id: r.id,
    type: "sdk_major",
    observedAt: r.publishedAt,
    subject: { pkg: RELEASE_PKG },
    evidence: { source: "web", title: `${RELEASE_PKG} ${r.version}`, url: r.url },
  };
}

export async function loadRelease(env: Env, id: string): Promise<Release | null> {
  if (!RELEASE_ID.test(id)) return null;
  return parseRelease(await env.DB.prepare("SELECT * FROM releases WHERE id = ?1").bind(id).first());
}

export const releaseTitle = (r: Release) => `${RELEASE_PKG} ${r.version} is out`;
export const RELEASE_BODY = "Tap, then Read the release notes to get the new version.";

// Returns the number of release alerts Expo accepted. `clock` is read at the start, at the claim and after each
// Expo request, as in push.ts send(); a Date is a fixed clock (tests).
export async function sendReleasePushes(env: Env, now: Date | (() => Date), fetchImpl?: typeof fetch): Promise<number> {
  const clock = typeof now === "function" ? now : () => now;
  const start = clock();
  const at0 = start.toISOString();
  // The newest active release; a malformed newest row hides no valid older one, because only valid rows are taken.
  const rows = await env.DB.prepare(
    "SELECT * FROM releases WHERE published_at <= ?1 AND until > ?1 ORDER BY published_at DESC, id DESC LIMIT 20",
  ).bind(at0).all();
  const release = rows.results.map((r) => parseRelease(r as Record<string, unknown>)).find((r) => r !== null) ?? null;
  if (!release) return 0;

  const windowStart = new Date(start.getTime() - WINDOW_MS).toISOString();
  const inflightStart = new Date(start.getTime() - WINDOW_MS - MAX_RUN_MS).toISOString();
  const devices = await env.DB.prepare(
    `SELECT d.token, d.updated_at FROM devices d
     WHERE d.registered_at < ?2
       AND NOT EXISTS (SELECT 1 FROM pushes p WHERE p.token = d.token AND p.event_id = ?1)
       AND NOT ${blockedBy("d.token", "?3", "?4")}
     ORDER BY d.registered_at, d.token LIMIT ?5`,
  ).bind(release.id, release.publishedAt, windowStart, inflightStart, PHONES_PER_RUN).all();
  const phones = devices.results
    .filter((d) => parseToken(d.token) !== null)
    .map((d) => ({ token: d.token as string, savedAt: d.updated_at as string }));
  if (phones.length === 0) return 0;

  const claimRead = clock().getTime();
  const claimAt = Math.max(start.getTime(), claimRead);
  let wentBack = claimRead < start.getTime();
  // A run that reads past start + MAX_RUN_MS here could not finish in time: it sends nothing (push.ts).
  if (claimAt > start.getTime() + MAX_RUN_MS) return 0;
  const at = new Date(claimAt).toISOString();
  type Planned = Sent & { savedAt: string };
  const planned: Planned[] = phones.map((p) => ({
    token: p.token, savedAt: p.savedAt, eventId: release.id, pushId: crypto.randomUUID(), title: releaseTitle(release), body: RELEASE_BODY,
  }));
  // Claim before sending, re-checking in one statement that the phone is still registered and signed up before the
  // release, the release is still the same row and still active at the claim time, and the phone has no alert inside
  // the window (push.ts blockedBy). Only rows this run inserted are sent.
  const claim = env.DB.prepare(
    `INSERT OR IGNORE INTO pushes (token, event_id, push_id, sent_at, status)
     SELECT ?1, ?2, ?3, ?4, 'claimed'
     WHERE EXISTS (SELECT 1 FROM devices WHERE token = ?1 AND registered_at < ?7)
       AND EXISTS (SELECT 1 FROM releases WHERE id = ?2 AND version IS ?8 AND url IS ?9 AND published_at IS ?7 AND until IS ?10
                     AND published_at <= ?4 AND until > ?4)
       AND NOT ${blockedBy("?1", "?5", "?6")}`,
  );
  const claimed = await env.DB.batch(planned.map((p) => claim.bind(p.token, p.eventId, p.pushId, at,
    new Date(claimRead - WINDOW_MS).toISOString(), new Date(claimRead - WINDOW_MS - MAX_RUN_MS).toISOString(),
    release.publishedAt, release.version, release.url, release.until)));
  const won = planned.filter((_, i) => (claimed[i]?.meta.changes ?? 0) > 0);
  if (won.length === 0) return 0;

  const takeBack = async (list: Planned[]) => {
    if (!list.length) return;
    const unclaim = env.DB.prepare("DELETE FROM pushes WHERE event_id = ?1 AND push_id = ?2 AND status = 'claimed'");
    try { await env.DB.batch(list.map((p) => unclaim.bind(p.eventId, p.pushId))); }
    catch (e) { console.error("[release] releasing unsent claims failed:", (e as Error)?.name); }
  };
  // A run whose clock passed its limit after the claim sends nothing: the claims are taken back (push.ts).
  let latest = claimAt;
  const check = clock().getTime();
  wentBack ||= check < latest;
  latest = Math.max(latest, check);
  if (latest > start.getTime() + MAX_RUN_MS) { await takeBack(won); return 0; }
  // A phone removed since its claim is not sent to; nor is any phone if the release was removed or ended meanwhile.
  const stillRelease = await env.DB.prepare("SELECT 1 FROM releases WHERE id = ?1 AND until > ?2").bind(release.id, new Date(latest).toISOString()).first();
  if (!stillRelease) { await takeBack(won); return 0; }
  const still = new Set((await env.DB.prepare("SELECT token FROM devices WHERE token IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(won.map((p) => p.token))).all()).results.map((d) => d.token as string));
  const toSend = won.filter((p) => still.has(p.token));
  await takeBack(won.filter((p) => !still.has(p.token)));
  if (toSend.length === 0) return 0;

  let accepted = 0, answered = 0;
  for (let i = 0; i < toSend.length; i += EXPO_BATCH) {
    const batch = toSend.slice(i, i + EXPO_BATCH);
    const out = await sendBatch(batch, fetchImpl);
    const read = clock().getTime();
    wentBack ||= read < latest;
    const doneAt = new Date(wentBack ? claimAt + MAX_RUN_MS : read).toISOString();
    latest = Math.max(latest, read);
    if (out?.some((o) => o.ok || o.usable)) answered++;
    const update = env.DB.prepare("UPDATE pushes SET status = ?3, ticket = ?4, sent_at = ?5 WHERE event_id = ?1 AND push_id = ?2");
    const stmts = batch.map((p, j) => {
      const o = out?.[j];
      if (o?.ok) accepted++;
      return update.bind(p.eventId, p.pushId, o?.ok ? "sent" : "failed", o ? (o.ok ? o.id : o.error) : "request failed", doneAt);
    });
    for (const [j, o] of (out ?? []).entries()) {
      if (!o.ok && o.error === "DeviceNotRegistered") stmts.push(env.DB.prepare("DELETE FROM devices WHERE token = ?1 AND updated_at = ?2").bind(batch[j]!.token, batch[j]!.savedAt));
    }
    await env.DB.batch(stmts);
  }
  // Expo gave no usable reply: the claims are recorded as failed (never retried), and the run is an error run.
  if (answered === 0) throw new UpstreamError("status");
  return accepted;
}
