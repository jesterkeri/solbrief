import { parseProfile, parseToken } from "./devices";
import { boundedFetch, UpstreamError } from "./http";
import { rank } from "./ranker";
import { rowToEvent } from "./store";
import type { Env, Event } from "./types";
import { cutText } from "./values";

// The push sender (handoff section 3 and 6): every window, for each registered phone, run the ranker
// over recent events and send its one push, if any, through Expo's push service (FCM underneath).
// Delivery is at most once per (phone, event): the event is recorded as pushed before the send, so a
// failed or unknown send is never retried and never repeats. A phone gets at most one push a window.

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const WINDOW_MS = 30 * 60_000;            // matches the cron; a phone is never pushed twice inside it
const EXPO_BATCH = 100;                          // Expo accepts up to 100 messages per request
const MAX_EVENTS = 1000;
const MARKET_LOOKBACK_MS = 8 * 24 * 3_600_000;  // the ranker's longest age limit is 7 days (SDK majors)
export const BRIEF_CHANNEL_ID = "brief";         // the Android channel the app creates

type Sent = { token: string; eventId: string; pushId: string; title: string; body: string };

// Recent events the ranker could still act on: anything observed in the last 8 days, plus
// opportunities whose deadline has not passed (or that have none).
async function loadEvents(env: Env, now: Date): Promise<Event[]> {
  const rows = await env.DB.prepare(
    `SELECT * FROM events WHERE observed_at >= ?1 OR (type = 'opportunity' AND (deadline IS NULL OR deadline >= ?2))
     ORDER BY observed_at DESC, id LIMIT ?3`,
  ).bind(new Date(now.getTime() - MARKET_LOOKBACK_MS).toISOString(), now.toISOString(), MAX_EVENTS).all();
  const out: Event[] = [];
  for (const r of rows.results) {
    try { out.push(rowToEvent(r)); } catch { /* a corrupt row is skipped, never fatal */ }
  }
  return out;
}

export function title(e: Event): string {
  switch (e.type) {
    case "price_move": return `${e.subject.token ?? "A token"} moved`;
    case "liquidity_withdrawal": return "Liquidity left a pool you follow";
    case "sdk_major": return `New major: ${e.subject.pkg ?? "a package you use"}`;
    case "opportunity": return cutText(e.evidence.title ?? "New opportunity", 60) || "New opportunity";
  }
}

// Sends one batch to Expo. Returns per-message outcomes in order, or null when the whole request failed.
async function sendBatch(batch: Sent[], fetchImpl?: typeof fetch): Promise<({ ok: true; id: string } | { ok: false; error: string })[] | null> {
  const messages = batch.map((m) => ({
    to: m.token, title: m.title, body: m.body, priority: "high", channelId: BRIEF_CHANNEL_ID,
    data: { eventId: m.eventId, pushId: m.pushId },
  }));
  try {
    const res = await boundedFetch(EXPO_PUSH_URL, {
      method: "POST", body: JSON.stringify(messages), maxBytes: 256 * 1024, timeoutMs: 10_000,
      headers: { "content-type": "application/json", accept: "application/json" }, ...(fetchImpl ? { fetchImpl } : {}),
    });
    if (res.status !== 200) return null;
    const data = (JSON.parse(res.text) as { data?: unknown }).data;
    if (!Array.isArray(data) || data.length !== batch.length) return null;
    return data.map((t: unknown) => {
      const r = (t ?? {}) as { status?: unknown; id?: unknown; details?: { error?: unknown } };
      if (r.status === "ok" && typeof r.id === "string") return { ok: true as const, id: r.id.slice(0, 100) };
      const code = typeof r.details?.error === "string" ? r.details.error : "error";
      return { ok: false as const, error: /^[A-Za-z]{1,40}$/.test(code) ? code : "error" };
    });
  } catch (e) {
    if (!(e instanceof UpstreamError) && !(e instanceof SyntaxError)) throw e;
    return null;
  }
}

// Returns the number of pushes Expo accepted.
export async function sendPushes(env: Env, now: Date, fetchImpl?: typeof fetch): Promise<number> {
  const devices = await env.DB.prepare("SELECT token, profile, last_push_at FROM devices ORDER BY registered_at, token LIMIT 500").all();
  if (devices.results.length === 0) return 0;
  const events = await loadEvents(env, now);
  if (events.length === 0) return 0;
  const ids = new Set(events.map((e) => e.id));
  // Earlier pushes of these events, per phone (only these events can matter to the ranker).
  const history = await env.DB.prepare(
    `SELECT token, event_id FROM pushes WHERE event_id IN (SELECT id FROM events WHERE observed_at >= ?1 OR (type = 'opportunity' AND (deadline IS NULL OR deadline >= ?2)))`,
  ).bind(new Date(now.getTime() - MARKET_LOOKBACK_MS).toISOString(), now.toISOString()).all();
  const pushed = new Map<string, string[]>();
  for (const r of history.results) {
    const t = r.token as string, id = r.event_id as string;
    if (!ids.has(id)) continue;
    pushed.set(t, [...(pushed.get(t) ?? []), id]);
  }

  const planned: Sent[] = [];
  for (const d of devices.results) {
    const token = parseToken(d.token);
    if (!token) continue;
    const last = typeof d.last_push_at === "string" ? Date.parse(d.last_push_at) : NaN;
    if (Number.isFinite(last) && now.getTime() - last < WINDOW_MS - 60_000) continue; // one push per window
    let profile;
    try { profile = parseProfile(JSON.parse(d.profile as string)); } catch { profile = null; }
    if (!profile) continue;
    const r = rank({ ...profile, pushedEventIds: pushed.get(token) ?? [] }, events, now);
    if (!r.push) continue;
    const reason = r.reasons[r.push.id]?.[0] ?? "";
    planned.push({ token, eventId: r.push.id, pushId: crypto.randomUUID(), title: title(r.push), body: cutText(reason, 180) || title(r.push) });
  }
  if (planned.length === 0) return 0;

  // Claim before sending: only rows this run inserted are sent, so two overlapping runs never both send.
  const at = now.toISOString();
  const claim = env.DB.prepare(`INSERT OR IGNORE INTO pushes (token, event_id, push_id, sent_at, status) VALUES (?1, ?2, ?3, ?4, 'claimed')`);
  const claimed = await env.DB.batch(planned.map((p) => claim.bind(p.token, p.eventId, p.pushId, at)));
  const toSend = planned.filter((_, i) => (claimed[i]?.meta.changes ?? 0) > 0);
  if (toSend.length === 0) return 0;
  await env.DB.batch(toSend.map((p) => env.DB.prepare("UPDATE devices SET last_push_at = ?2 WHERE token = ?1").bind(p.token, at)));

  let accepted = 0;
  for (let i = 0; i < toSend.length; i += EXPO_BATCH) {
    const batch = toSend.slice(i, i + EXPO_BATCH);
    const out = await sendBatch(batch, fetchImpl);
    const update = env.DB.prepare("UPDATE pushes SET status = ?3, ticket = ?4 WHERE token = ?1 AND event_id = ?2");
    const stmts = batch.map((p, j) => {
      const o = out?.[j];
      if (o?.ok) accepted++;
      return update.bind(p.token, p.eventId, o?.ok ? "sent" : "failed", o ? (o.ok ? o.id : o.error) : "request failed");
    });
    // A phone Expo says is gone is unregistered (its history stays, see unregister).
    for (const [j, o] of (out ?? []).entries()) {
      if (!o.ok && o.error === "DeviceNotRegistered") stmts.push(env.DB.prepare("DELETE FROM devices WHERE token = ?1").bind(batch[j]!.token));
    }
    await env.DB.batch(stmts);
  }
  return accepted;
}
