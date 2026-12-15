import { WATCHED_PACKAGES } from "./config";
import type { UserProfile } from "./ranker";
import type { Env } from "./types";

// Registration: POST /devices {token, profile}; DELETE /devices {token}. Everything is checked against
// fixed bounds, so a stored profile is always one the ranker can use and storage cannot be blown up.

// Workers Free gives a run 10 ms CPU: a run ranks PHONES_PER_RUN phones, least recently checked first,
// so with MAX_DEVICES every phone is checked at least every 4 runs (2 hours).
export const MAX_DEVICES = 100;
export const PHONES_PER_RUN = 25;
// The longest a push run can last: Cloudflare stops a Cron Trigger invocation after 15 minutes of wall
// time (stated assumption, from Cloudflare's Workers limits). A claim still in flight (its run crashed
// or is still sending) blocks its phone until claim + WINDOW_MS + MAX_RUN_MS, since any send it made
// happened before its run ended (Codex push r3 F1).
export const MAX_RUN_MS = 15 * 60_000;
export const MAX_BODY_BYTES = 8 * 1024;
const TOKEN = /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{8,100}\]$/;
const SYMBOL = /^[A-Za-z0-9]{1,20}$/;
const POOL = /^[A-Za-z0-9]{20,64}$/;

export type Profile = Omit<UserProfile, "pushedEventIds">;
// `replaces`: this phone's earlier token, when Expo gave it a new one.
export type Registration = { token: string; profile: Profile; replaces?: string };

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

const strings = (v: unknown, max: number, ok: (s: string) => boolean): string[] | null => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) return null;
  const out: string[] = [];
  for (const s of v) {
    if (typeof s !== "string" || !ok(s)) return null;
    if (!out.includes(s)) out.push(s);
  }
  return out;
};

const text = (s: string, max: number) => s.trim() === s && s.length >= 1 && s.length <= max && !/[\u0000-\u001f\u007f]/.test(s);

// One spelling per device: Expo accepts both "ExpoPushToken[...]" and "ExponentPushToken[...]" for the
// same phone, so both are stored as the latter and the same phone is never two rows (adversary ps4).
export function parseToken(v: unknown): string | null {
  return typeof v === "string" && TOKEN.test(v) ? v.replace(/^ExpoPushToken\[/, "ExponentPushToken[") : null;
}

export function parseProfile(v: unknown): Profile | null {
  if (!isPlain(v)) return null;
  const known = ["followedTokens", "followedPools", "holdings", "skills", "region", "declaredPackages"];
  if (Object.keys(v).some((k) => !known.includes(k))) return null;
  const followedTokens = strings(v.followedTokens, 20, (s) => SYMBOL.test(s));
  const followedPools = strings(v.followedPools, 20, (s) => POOL.test(s));
  const skills = strings(v.skills, 30, (s) => text(s, 50));
  if (!followedTokens || !followedPools || !skills) return null;
  const holdings: Record<string, number> = Object.create(null);
  if (v.holdings !== undefined) {
    if (!isPlain(v.holdings) || Object.keys(v.holdings).length > 50) return null;
    for (const [k, n] of Object.entries(v.holdings)) {
      if (!SYMBOL.test(k) || typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1e12) return null;
      holdings[k] = n;
    }
  }
  const declaredPackages: Record<string, number> = Object.create(null);
  if (v.declaredPackages !== undefined) {
    if (!isPlain(v.declaredPackages)) return null;
    for (const [k, n] of Object.entries(v.declaredPackages)) {
      if (!(WATCHED_PACKAGES as readonly string[]).includes(k) || !Number.isSafeInteger(n) || (n as number) < 0 || (n as number) > 999) return null;
      declaredPackages[k] = n as number;
    }
  }
  let region: string | undefined;
  if (v.region !== undefined) {
    if (typeof v.region !== "string" || !text(v.region, 60)) return null;
    region = v.region;
  }
  return { followedTokens, followedPools, holdings: { ...holdings }, skills, ...(region ? { region } : {}), declaredPackages: { ...declaredPackages } };
}

export function parseRegistration(v: unknown): Registration | null {
  if (!isPlain(v) || Object.keys(v).some((k) => !["token", "profile", "replaces"].includes(k))) return null;
  const token = parseToken(v.token);
  const profile = parseProfile(v.profile);
  const replaces = v.replaces === undefined ? undefined : parseToken(v.replaces);
  if (!token || !profile || replaces === null) return null;
  return { token, profile, ...(replaces && replaces !== token ? { replaces } : {}) };
}

// The body as JSON, or null when it is too large, not JSON, or not declared as JSON.
export async function readJson(req: Request): Promise<unknown | null> {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")) return null;
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return null;
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(buf));
  } catch {
    return null;
  }
}

// The app numbers its requests (x-change): each one higher than every earlier one from that phone, whatever its
// clock says. The highest number applied is kept for each token, and a request that is not higher arrived late
// (the app gave up on it) and changes nothing, on or off (Codex alerts r2 F1, F5), for as long as the number is kept.
export function parseChange(v: string | null): number | null {
  return v !== null && /^\d{1,15}$/.test(v) ? Number(v) : null;
}
// Kept for every registered phone and for the last this many others, so strangers cannot grow storage (adversary
// alerts r5).
const CHANGES_KEPT = 500;
// The app renews its registration on every start, so one this old belongs to a phone that no longer opens the app.
// It keeps its place until a new phone needs it.
const UNUSED_MS = 30 * 24 * 60 * 60_000;

// A late request's answer: the highest number applied, and whether this phone is registered now. A phone that
// lost its count (a reinstall) goes on from there.
export type Late = { after: number; registered: boolean };

type Latest = { change: number; mark: string; registered: number };
const LATEST = (env: Env, token: string) =>
  env.DB.prepare("SELECT change, mark, EXISTS (SELECT 1 FROM devices WHERE token = ?1) AS registered FROM device_changes WHERE token = ?1").bind(token);

// Applies `writes` only if `change` is the highest number yet for this token, all in one transaction. Null: applied.
// A request without a number (not from the app) is applied as it comes, but never to a phone that numbers its
// requests: nothing says which of its changes it is older than (Codex alerts r3 F1).
async function inOrder(env: Env, token: string, change: number | null, off: boolean, at: string, writes: (ok: string) => D1PreparedStatement[]): Promise<{ late: Late | null; changes: number[] }> {
  if (change === null) {
    const rs = await env.DB.batch([...writes("NOT EXISTS (SELECT 1 FROM device_changes WHERE token = ?1)"), LATEST(env, token)]);
    const row = rs.pop()!.results[0] as Latest | undefined;
    return { late: row ? { after: row.change, registered: row.registered === 1 } : null, changes: rs.map((r) => r.meta.changes ?? 0) };
  }
  // `mark` is this request's own: two requests with the same number are not both applied.
  const mark = crypto.randomUUID();
  const [, ...rest] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO device_changes (token, change, mark, off, changed_at) VALUES (?1, ?2, ?3, ?5, ?4)
       ON CONFLICT(token) DO UPDATE SET change = excluded.change, mark = excluded.mark, off = excluded.off, changed_at = excluded.changed_at
       WHERE excluded.change > device_changes.change`,
    ).bind(token, change, mark, at, off ? 1 : 0),
    ...writes(`EXISTS (SELECT 1 FROM device_changes WHERE token = ?1 AND mark = '${mark}')`),
    env.DB.prepare(
      // This request's own row counts as the newest, whatever its time says (Codex final r1 F3).
      `DELETE FROM device_changes WHERE token NOT IN (SELECT token FROM devices) AND token NOT IN
         (SELECT token FROM device_changes WHERE token NOT IN (SELECT token FROM devices) ORDER BY token = ?1 DESC, changed_at DESC LIMIT ?2)`,
    ).bind(token, CHANGES_KEPT),
    LATEST(env, token),
  ]);
  const now = rest.pop()!.results[0] as Latest;
  return { late: now.mark === mark ? null : { after: now.change, registered: now.registered === 1 }, changes: rest.map((r) => r.meta.changes ?? 0) };
}

// "registered" | "full" (MAX_DEVICES other phones already registered) | Late.
export async function register(env: Env, r: Registration, now: Date, change: number | null = null): Promise<"registered" | "full" | Late> {
  const at = now.toISOString();
  // The phone's earlier token was turned off, and the phone does not know it (its own save failed): its new token is
  // not signed up either (Codex alerts r3 F3). A token Expo called gone was not turned off, so its successor is.
  if (r.replaces && (await env.DB.prepare("SELECT off FROM device_changes WHERE token = ?1").bind(r.replaces).first<{ off: number }>())?.off === 1)
    return { after: change ?? 0, registered: false };
  // One statement, so the cap cannot be raced past: a new token is inserted only while fewer than
  // MAX_DEVICES rows exist; an existing token is always updated.
  const { late, changes } = await inOrder(env, r.token, change, false, at, (ok) => [env.DB.prepare(
    // One phone, one place: the new token takes the old one's (Codex alerts r3 F11).
    `DELETE FROM devices WHERE token = ?2 AND ?2 <> ?1 AND ${ok}`,
  ).bind(r.token, r.replaces ?? r.token), env.DB.prepare(
    // One phone, one history: its alerts move to the new token, the one being sent too, so the 30 minutes and "never
    // the same event twice" hold across the change (Codex final r1 F2). Moved, not copied, so it never grows.
    `INSERT INTO pushes (token, event_id, push_id, sent_at, status, ticket)
     SELECT ?1, event_id, push_id, sent_at, status, ticket FROM pushes WHERE token = ?2 AND ?2 <> ?1 AND ${ok}
     ON CONFLICT(token, event_id) DO UPDATE SET push_id = excluded.push_id, sent_at = excluded.sent_at, status = excluded.status, ticket = excluded.ticket
     WHERE excluded.sent_at > pushes.sent_at`,
  ).bind(r.token, r.replaces ?? r.token), env.DB.prepare(
    `DELETE FROM pushes WHERE token = ?2 AND ?2 <> ?1 AND ${ok}`,
  ).bind(r.token, r.replaces ?? r.token), env.DB.prepare(
    // Full: the phone unused the longest gives its place to a new one.
    `DELETE FROM devices WHERE (SELECT COUNT(*) FROM devices) >= ?2 AND NOT EXISTS (SELECT 1 FROM devices WHERE token = ?1)
       AND token = (SELECT token FROM devices WHERE updated_at < ?3 ORDER BY updated_at, token LIMIT 1) AND ${ok}`,
  ).bind(r.token, MAX_DEVICES, new Date(now.getTime() - UNUSED_MS).toISOString()), env.DB.prepare(
    `INSERT INTO devices (token, profile, registered_at, updated_at)
     SELECT ?1, ?2, ?3, ?3 WHERE (EXISTS (SELECT 1 FROM devices WHERE token = ?1) OR (SELECT COUNT(*) FROM devices) < ?4) AND ${ok}
     ON CONFLICT(token) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`,
  ).bind(r.token, JSON.stringify(r.profile), at, MAX_DEVICES)]);
  return late ?? (changes[4]! > 0 ? "registered" : "full");
}

// The device's alert history in `pushes` stays: registering the same token again must not alert
// it again about events it was already alerted about.
export async function unregister(env: Env, token: string, now = new Date(), change: number | null = null): Promise<Late | null> {
  const { late } = await inOrder(env, token, change, true, now.toISOString(), (ok) => [
    env.DB.prepare(`DELETE FROM devices WHERE token = ?1 AND ${ok}`).bind(token),
  ]);
  return late;
}

// Whether an alert to this phone is being sent right now: the sender claims it in `pushes` before it asks Expo, and
// claims only for a registered phone. A removal is confirmed only once there is none, so no alert is handed to Expo
// after that (Codex alerts r2 F2). A claim older than a run can last was left by a run that stopped.
export async function sending(env: Env, token: string, now: Date): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 FROM pushes WHERE token = ?1 AND status = 'claimed' AND sent_at > ?2")
    .bind(token, new Date(now.getTime() - MAX_RUN_MS).toISOString()).first());
}

// Whether Expo refused the last alert to this phone, or it is not known to have gone out (no answer, or a run that
// stopped after claiming it), within the last day: Settings says so (Codex alerts r2 F8, r3 F8).
export async function lastAlertFailed(env: Env, token: string, now: Date): Promise<boolean> {
  const r = await env.DB.prepare("SELECT status FROM pushes WHERE token = ?1 AND (status <> 'claimed' OR sent_at <= ?3) AND sent_at > ?2 ORDER BY sent_at DESC LIMIT 1")
    .bind(token, new Date(now.getTime() - 24 * 60 * 60_000).toISOString(), new Date(now.getTime() - MAX_RUN_MS).toISOString()).first<{ status: string }>();
  return !!r && r.status !== "sent";
}
