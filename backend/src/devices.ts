import { WATCHED_PACKAGES } from "./config";
import type { UserProfile } from "./ranker";
import type { Env } from "./types";

// Registration: POST /devices {token, profile}; DELETE /devices {token}. Everything is checked against
// fixed bounds, so a stored profile is always one the ranker can use and storage cannot be blown up.

// Workers Free gives a run 10 ms CPU: a run ranks PHONES_PER_RUN phones, least recently checked first,
// so with MAX_DEVICES every phone is checked at least every 4 runs (2 hours).
export const MAX_DEVICES = 100;
export const PHONES_PER_RUN = 25;
export const MAX_BODY_BYTES = 8 * 1024;
const TOKEN = /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{8,100}\]$/;
const SYMBOL = /^[A-Za-z0-9]{1,20}$/;
const POOL = /^[A-Za-z0-9]{20,64}$/;

export type Profile = Omit<UserProfile, "pushedEventIds">;
export type Registration = { token: string; profile: Profile };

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
  if (!isPlain(v) || Object.keys(v).some((k) => k !== "token" && k !== "profile")) return null;
  const token = parseToken(v.token);
  const profile = parseProfile(v.profile);
  return token && profile ? { token, profile } : null;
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

// When the app made the request, by its own clock: only ever compared with the same phone's other requests.
export function parseSentAt(v: string | null): number | null {
  return v !== null && /^\d{1,15}$/.test(v) ? Number(v) : null;
}
const REMOVAL_KEPT_MS = 10 * 60_000;

// "registered" | "full" (MAX_DEVICES other phones already registered) | "removed" (this phone was removed
// after the app made this request, which arrived late: Codex alerts r1 F1).
export async function register(env: Env, r: Registration, now: Date, sentAt: number | null = null): Promise<"registered" | "full" | "removed"> {
  const at = now.toISOString();
  const cutoff = new Date(now.getTime() - REMOVAL_KEPT_MS).toISOString();
  // One statement, so the cap cannot be raced past: a new token is inserted only while fewer than
  // MAX_DEVICES rows exist; an existing token is always updated.
  const res = await env.DB.prepare(
    `INSERT INTO devices (token, profile, registered_at, updated_at)
     SELECT ?1, ?2, ?3, ?3 WHERE (EXISTS (SELECT 1 FROM devices WHERE token = ?1) OR (SELECT COUNT(*) FROM devices) < ?4)
       AND NOT EXISTS (SELECT 1 FROM removals WHERE token = ?1 AND sent_at >= ?5 AND removed_at >= ?6)
     ON CONFLICT(token) DO UPDATE SET profile = excluded.profile, updated_at = excluded.updated_at`,
  ).bind(r.token, JSON.stringify(r.profile), at, MAX_DEVICES, sentAt, cutoff).run();
  if ((res.meta.changes ?? 0) > 0) return "registered";
  const late = await env.DB.prepare("SELECT 1 FROM removals WHERE token = ?1 AND sent_at >= ?2 AND removed_at >= ?3").bind(r.token, sentAt, cutoff).first();
  return late ? "removed" : "full";
}

// The device's alert history in `pushes` stays: registering the same token again must not alert
// it again about events it was already alerted about.
export async function unregister(env: Env, token: string, now = new Date(), sentAt: number | null = null): Promise<void> {
  const remove = env.DB.prepare("DELETE FROM devices WHERE token = ?1").bind(token);
  if (sentAt === null) return void (await remove.run());
  await env.DB.batch([
    remove,
    env.DB.prepare("DELETE FROM removals WHERE removed_at < ?1").bind(new Date(now.getTime() - REMOVAL_KEPT_MS).toISOString()),
    env.DB.prepare(
      `INSERT INTO removals (token, sent_at, removed_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(token) DO UPDATE SET sent_at = MAX(sent_at, excluded.sent_at), removed_at = excluded.removed_at`,
    ).bind(token, sentAt, now.toISOString()),
  ]);
}
