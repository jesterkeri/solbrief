import { parseProfile, parseToken, PHONES_PER_RUN, type Profile } from "./devices";
import { boundedFetch, UpstreamError } from "./http";
import { PartialRunError } from "./runner";
import { changePoints, CLOCK_SKEW_MS, FIT_MAX_POINTS, FRESH_WINDOW_HOURS, MAX_PUSH_AGE_HOURS, NO_DEADLINE_POINTS, OPP_MATCH_POINTS, OPP_PUSH_BAR, pushCheckTimes, rank, SDK_MAX_PUSH_AGE_HOURS } from "./ranker";

// A listing with no deadline scores at most OPP_MATCH + FIT_MAX + NO_DEADLINE once its freshness is gone,
// below the bar, so it can push only within FRESH_WINDOW_HOURS of being observed and older ones are not
// loaded (adversary ps25: they piled up, never deleted, and were ranked for every phone). Checked here so a
// change to the points cannot silently stop such listings from pushing.
if (OPP_MATCH_POINTS + FIT_MAX_POINTS + NO_DEADLINE_POINTS >= OPP_PUSH_BAR) throw new Error("push: a listing with no deadline could push after its freshness ends; loadEvents must load it");
import { rowToEvent } from "./store";
import type { Env, Event } from "./types";
import { cutText } from "./values";

// The push sender (handoff section 3 and 6): every window, for each registered phone, run the ranker
// over recent events and send its one push, if any, through Expo's push service (FCM underneath).
// Delivery is at most once per (phone, event): the event is recorded as pushed before the send, so a
// failed or unknown send is never retried and never repeats. A phone gets at most one push a window.

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const WINDOW_MS = 30 * 60_000;
// The longest a push run can last: Cloudflare stops a Cron Trigger invocation after 15 minutes of wall
// time (stated assumption, from Cloudflare's Workers limits). A claim still in flight (its run crashed
// or is still sending) blocks its phone until claim + WINDOW_MS + MAX_RUN_MS, since any send it made
// happened before its run ended (Codex push r3 F1).
export const MAX_RUN_MS = 15 * 60_000;
// Rankings at change points allowed in one run, over all claimed phones. A phone whose check would need
// more is not sent to this run (its claim is deleted and a later run decides again), so a gap between the
// readings that holds many change points costs bounded CPU (adversary ps22c).
export const MAX_CHANGE_POINT_RANKS = 25;
// A phone is blocked when it has a push recorded inside the window: a finished one (sent or failed) by
// the time recorded after its Expo request returned, never earlier than the real send; one still claimed
// by its claim time plus the longest a run can last. ?A is the window start, ?B the in-flight start.
const blockedBy = (token: string, a: string, b: string) =>
  `EXISTS (SELECT 1 FROM pushes p WHERE p.token = ${token}
     AND ((p.status = 'claimed' AND p.sent_at > ${b}) OR (p.status <> 'claimed' AND p.sent_at > ${a})))`;            // matches the cron; a phone is never pushed twice inside it
const EXPO_BATCH = 100;                          // Expo accepts up to 100 messages per request
const MAX_EVENTS = 1000;                         // per kind (market, SDK, opportunity), matching this run's phones
export const BRIEF_CHANNEL_ID = "brief";         // the Android channel the app creates

type Sent = { token: string; eventId: string; pushId: string; title: string; body: string };

// The events that could push for at least one of this run's phones (couldPush, in SQL), per kind and
// each bounded on its own, so no kind crowds out another and old but open opportunities are never cut
// by newer market events (adversary ps2). Ages are the ranker's push limits plus a margin, so this is
// a superset; the ranker still decides. SQLite's lower() and trim() fold only ASCII, so a token or skill
// holding anything else (accents, no-break spaces, tabs) is always loaded and left to couldPush and the
// ranker, which fold as JavaScript does (adversary ps3). JSON is only read from rows that hold valid JSON, so a corrupt
// row cannot fail the query.
const J = (col: string, path: string) => `(CASE WHEN json_valid(${col}) THEN json_extract(${col}, '${path}') END)`;
const SKILLS = `COALESCE(CASE WHEN json_valid(requirements) THEN CASE WHEN json_type(requirements, '$.skills') = 'array' THEN json_extract(requirements, '$.skills') END END, '[]')`;

// Loads candidates; `capped` gets each kind that had more than MAX_EVENTS (only the first MAX_EVENTS in
// the query's order are kept, so the push may then differ from rank() over all events: the run reports it).
// `rows` receives each returned event's stored row as read, for the claim to compare against (Codex push r6).
async function loadEvents(env: Env, now: Date, profiles: Profile[], capped: string[], rows: Map<string, Record<string, unknown>>): Promise<Event[]> {
  const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString();
  // Phones are ranked at the claim's clock reading, which may be up to MAX_RUN_MS after the start (a later
  // reading sends nothing, see send), so every event known at any such time is loaded (adversary ps16c).
  const soon = new Date(now.getTime() + MAX_RUN_MS + CLOCK_SKEW_MS).toISOString();
  const low = (xs: string[]) => JSON.stringify([...new Set(xs.map((x) => x.trim().toLowerCase()))]);
  const tokens = low(profiles.flatMap((p) => p.followedTokens));
  const pools = JSON.stringify([...new Set(profiles.flatMap((p) => p.followedPools))]);
  const pkgs = JSON.stringify([...new Set(profiles.flatMap((p) => Object.keys(p.declaredPackages)))]);
  const skills = low(profiles.flatMap((p) => p.skills));
  const [market, sdk, opps] = await env.DB.batch([
    env.DB.prepare(
      `SELECT * FROM events WHERE type IN ('price_move', 'liquidity_withdrawal') AND observed_at >= ?1 AND observed_at <= ?2
         AND (lower(trim(${J("subject", "$.token")})) IN (SELECT value FROM json_each(?3)) OR ${J("subject", "$.token")} GLOB '*[^ -~]*'
              OR (type = 'liquidity_withdrawal' AND ${J("subject", "$.pool")} IN (SELECT value FROM json_each(?4))))
       ORDER BY observed_at DESC, id LIMIT ?5`,
    ).bind(ago(MAX_PUSH_AGE_HOURS + 1), soon, tokens, pools, MAX_EVENTS + 1),
    env.DB.prepare(
      `SELECT * FROM events WHERE type = 'sdk_major' AND observed_at >= ?1 AND observed_at <= ?2
         AND ${J("subject", "$.pkg")} IN (SELECT value FROM json_each(?3))
       ORDER BY observed_at DESC, id LIMIT ?4`,
    ).bind(ago(SDK_MAX_PUSH_AGE_HOURS + 1), soon, pkgs, MAX_EVENTS + 1),
    env.DB.prepare(
      `SELECT * FROM events WHERE type = 'opportunity' AND ((deadline IS NULL AND observed_at > ?5) OR deadline > ?1) AND observed_at <= ?2
         AND COALESCE(${J("evidence", "$.source")}, '') <> 'web'
         AND EXISTS (SELECT 1 FROM json_each(${SKILLS}) s WHERE lower(trim(s.value)) IN (SELECT value FROM json_each(?3)) OR s.value GLOB '*[^ -~]*')
       ORDER BY deadline IS NULL, deadline, observed_at DESC, id LIMIT ?4`,
    ).bind(now.toISOString(), soon, skills, MAX_EVENTS + 1, ago(FRESH_WINDOW_HOURS)),
  ]);
  const kinds = [["market", market!.results], ["sdk", sdk!.results], ["opportunity", opps!.results]] as const;
  for (const [kind, rows] of kinds) if (rows.length > MAX_EVENTS) capped.push(kind);
  const out: Event[] = [];
  for (const r of kinds.flatMap(([, rows]) => rows.slice(0, MAX_EVENTS)) as Record<string, unknown>[]) {
    try {
      const e = rowToEvent(r);
      if (wellFormed(e)) { out.push(e); rows.set(e.id, r); } // a corrupt row is skipped, never fatal (adversary ps1)
    } catch { /* unparsable JSON: skipped */ }
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const optStr = (v: unknown) => v === undefined || typeof v === "string";
const optNum = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v));

// The shape the ranker reads, checked field by field: one bad row must never stop every phone's push.
function wellFormed(e: Event): boolean {
  if (typeof e.id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(e.id) || typeof e.observedAt !== "string") return false;
  if (!isObj(e.subject) || !isObj(e.evidence)) return false;
  const s = e.subject, v = e.evidence;
  if (![s.token, s.pool, s.listingSlug, s.jobId, s.pkg].every(optStr)) return false;
  if (typeof v.source !== "string" || ![v.title, v.sponsor, v.deadlineQuote, v.prizeText, v.url, v.rewardToken, v.version, v.listingType, v.publishedAt, v.windowStart].every(optStr)) return false;
  if (![v.amountUsd, v.pctMove, v.priceUsd, v.rewardAmount, v.major].every(optNum)) return false;
  if (e.deadline !== undefined && typeof e.deadline !== "string") return false;
  if (e.requirements !== undefined) {
    const q = e.requirements as unknown;
    if (!isObj(q)) return false;
    const strs = (a: unknown) => a === undefined || (Array.isArray(a) && a.every((x) => typeof x === "string"));
    if (!strs(q.skills) || !strs(q.region) || !optStr(q.seniority) || !optStr(q.eligibility)) return false;
  }
  return true;
}

export function title(e: Event): string {
  switch (e.type) {
    case "price_move": return `${e.subject.token ?? "A token"} moved`;
    // Never "a pool you follow": a phone may follow only the token (adversary ps21).
    case "liquidity_withdrawal": return e.subject.token ? `Liquidity left a ${e.subject.token} pool` : "Liquidity left a pool";
    case "sdk_major": return `New major: ${e.subject.pkg ?? "a package you use"}`;
    case "opportunity": return cutText(e.evidence.title ?? "New opportunity", 60) || "New opportunity";
  }
}

// Sends one batch to Expo. Returns per-message outcomes in order, or null when the whole request failed.
// A ticket that is neither {status:"ok", id} nor {status:"error"} is not a usable reply: it is recorded
// as failed "invalid ticket" and does not count as Expo answering (Codex push r1 F3).
type Outcome = { ok: true; id: string } | { ok: false; error: string; usable: boolean };
async function sendBatch(batch: Sent[], fetchImpl?: typeof fetch): Promise<Outcome[] | null> {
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
    const parsed: unknown = JSON.parse(res.text);
    const data = isObj(parsed) ? parsed.data : undefined;
    if (!Array.isArray(data) || data.length !== batch.length) return null;
    return data.map((t: unknown): Outcome => {
      if (!isObj(t)) return { ok: false, error: "invalid ticket", usable: false };
      if (t.status === "ok" && typeof t.id === "string" && t.id) return { ok: true, id: t.id.slice(0, 100) };
      if (t.status !== "error") return { ok: false, error: "invalid ticket", usable: false };
      const details = isObj(t.details) ? t.details : {};
      const code = typeof details.error === "string" ? details.error : "error";
      return { ok: false, error: /^[A-Za-z]{1,40}$/.test(code) ? code : "error", usable: true };
    });
  } catch (e) {
    // Any failure of this request, whatever it is, fails this batch only (adversary ps1: a JSON null reply).
    if (!(e instanceof UpstreamError) && !(e instanceof SyntaxError)) console.error("[push] batch failed:", (e as Error)?.name);
    return null;
  }
}

const low = (s: string) => s.trim().toLowerCase();

// True for every event the ranker could make pushable for this profile (a superset: the ranker still
// decides). Mirrors ranker.ts score(): market events need a followed token or pool (held alone never
// pushes), opportunities a matched skill and a non-web source, SDK majors a declared package.
// The phone's skills and followed tokens, folded once per phone instead of once per event (CPU;
// adversary ps6, ps18).
const folded = new WeakMap<Profile, { skills: Set<string>; tokens: Set<string> }>();
const foldedOf = (p: Profile) => {
  let f = folded.get(p);
  if (!f) folded.set(p, (f = { skills: new Set(p.skills.map(low)), tokens: new Set(p.followedTokens.map(low)) }));
  return f;
};

export function couldPush(p: Profile, e: Event): boolean {
  if (e.type === "price_move" || e.type === "liquidity_withdrawal") {
    const tok = e.subject.token;
    if (tok && foldedOf(p).tokens.has(low(tok))) return true;
    return e.type === "liquidity_withdrawal" && !!e.subject.pool && p.followedPools.includes(e.subject.pool);
  }
  if (e.type === "opportunity") {
    if (e.evidence.source === "web") return false;
    const have = foldedOf(p).skills;
    return (e.requirements?.skills ?? []).some((s) => have.has(low(s)));
  }
  return !!e.subject.pkg && Object.hasOwn(p.declaredPackages, e.subject.pkg);
}

// Returns the number of pushes Expo accepted. One push per phone per rolling 30 minutes of real time: a
// push claimed at t blocks that phone until t + 30 min exactly (Codex push r1 F1). `now` is the clock: a
// function is read at the start of the run and again at the claim, so a run that starts late still
// records and checks the time it really sends (Codex push r2 F1); a Date is a fixed clock (tests). When a
// kind had more candidates than MAX_EVENTS the run still sends, then reports a partial run (ok=0) naming
// the kinds (Codex push r1 F2).
export async function sendPushes(env: Env, now: Date | (() => Date), fetchImpl?: typeof fetch): Promise<number> {
  const capped: string[] = [];
  const clock = typeof now === "function" ? now : () => now;
  const n = await send(env, clock, capped, fetchImpl);
  if (capped.length) throw new PartialRunError(n, `candidates capped at ${MAX_EVENTS}: ${capped.join(", ")}`);
  return n;
}

async function send(env: Env, clock: () => Date, capped: string[], fetchImpl?: typeof fetch): Promise<number> {
  const now = clock();
  const windowStart = new Date(now.getTime() - WINDOW_MS).toISOString();
  const inflightStart = new Date(now.getTime() - WINDOW_MS - MAX_RUN_MS).toISOString();
  const devices = await env.DB.prepare(
    // The window comes from `pushes`, which outlives DELETE /devices: removing and registering a phone
    // again does not reset it (adversary ps1). A phone never checked waits from when it registered, so
    // registering new phones never jumps the queue ahead of phones already waiting (adversary ps4).
    // Phones already pushed in this window, or with a push still in flight, take no slot.
    `SELECT d.token, d.profile FROM devices d WHERE NOT ${blockedBy("d.token", "?2", "?3")}
     ORDER BY COALESCE(d.checked_at, d.registered_at), d.checked_at IS NOT NULL, d.token LIMIT ?1`,
  ).bind(PHONES_PER_RUN, windowStart, inflightStart).all();
  if (devices.results.length === 0) return 0;
  const tokens = JSON.stringify(devices.results.map((d) => d.token));
  await env.DB.prepare("UPDATE devices SET checked_at = ?1 WHERE token IN (SELECT value FROM json_each(?2))").bind(now.toISOString(), tokens).run();
  // Phones that may get a push this window, with their profiles.
  // `stored` is the profile text as read, for the claim.
  const phones: { token: string; profile: Profile; stored: string }[] = [];
  for (const d of devices.results) {
    // Validated, but used exactly as stored: the claim, the history and Expo all see the row's own token,
    // whatever spelling an earlier build stored it under (adversary ps14).
    if (!parseToken(d.token)) continue;
    const token = d.token as string;
    let profile;
    try { profile = parseProfile(JSON.parse(d.profile as string)); } catch { profile = null; }
    if (profile) phones.push({ token, profile, stored: d.profile as string });
  }
  if (phones.length === 0) return 0;
  const rows = new Map<string, Record<string, unknown>>();
  const events = await loadEvents(env, now, phones.map((p) => p.profile), capped, rows);
  if (events.length === 0) return 0;
  // Earlier pushes of these events to these phones.
  const history = await env.DB.prepare(
    `SELECT token, event_id FROM pushes WHERE token IN (SELECT value FROM json_each(?1)) AND event_id IN (SELECT value FROM json_each(?2))`,
  ).bind(JSON.stringify(phones.map((p) => p.token)), JSON.stringify(events.map((e) => e.id))).all();
  const pushed = new Map<string, string[]>();
  for (const r of history.results) {
    const t = r.token as string, id = r.event_id as string;
    const list = pushed.get(t);
    if (list) list.push(id); else pushed.set(t, [id]);
  }

  // The claim's clock is read here, before ranking, and each phone is ranked at that time: everything
  // that depends on time (the age limits, the push bar, an opportunity's deadline) is judged at the same
  // instant the claim stores and checks, with no await between the ranking and the claim statement, so
  // an event that ages out after the load is not sent (Codex push r7 F1).
  const claimRead = clock().getTime();
  const claimAt = Math.max(now.getTime(), claimRead);
  let wentBack = claimRead < now.getTime();
  const at = new Date(claimAt).toISOString();
  const rankAt = new Date(claimAt);
  // Events were loaded only up to what is known by start + MAX_RUN_MS: a claim reading past that could
  // miss an event the ranker would pick, so this run sends nothing (adversary ps16c). The phones wait
  // their next turn in the queue.
  if (claimAt > now.getTime() + MAX_RUN_MS) return 0;
  type Planned = Sent & { stored: string; row: Record<string, unknown>; user: Parameters<typeof rank>[0]; cands: Event[] };
  const planned: Planned[] = [];
  for (const { token, profile, stored } of phones) {
    let r;
    // Only events that could push for this phone are ranked: the ranker scores each event on its own,
    // so the top pushable event is the same, and the run stays inside the Workers CPU limit.
    const user = { ...profile, pushedEventIds: pushed.get(token) ?? [] };
    const cands = events.filter((e) => couldPush(profile, e));
    try {
      r = rank(user, cands, rankAt, { reasonsFor: "push" });
    } catch (e) {
      console.error("[push] rank failed:", (e as Error)?.name); // this phone only
      continue;
    }
    if (!r.push) continue;
    const reason = r.reasons[r.push.id]?.[0] ?? "";
    planned.push({ token, eventId: r.push.id, pushId: crypto.randomUUID(), title: title(r.push), body: cutText(reason, 180) || title(r.push),
      stored, row: rows.get(r.push.id)!, user, cands });
  }
  if (planned.length === 0) return 0;

  // Claim before sending: only rows this run inserted are sent. The claim itself re-checks, in one
  // statement, that the phone is still registered and has no push inside this window, so a phone removed
  // meanwhile or an overlapping run never leads to a send (adversary ps1).
  // The claim is the consistency point for the push's own inputs (Codex push r6): it succeeds only if the
  // phone's stored profile is still the exact text ranked, and the chosen event's stored row still holds
  // exactly the values ranked, with an opportunity's deadline (if any) still after the claim time (the
  // ranker reads deadlines only on opportunities). A profile or event changed meanwhile sends nothing; the
  // phone is ranked again on the changed data at its next turn in the queue (a phone goes to the back of the
  // queue when it is selected, whether or not its claim succeeds, so no phone whose claims keep failing
  // can hold the front of the queue, adversary ps14). Limit: other events are taken as loaded; one that arrives or changes after
  // the load (which could have ranked above the chosen one) is ranked at the phone's next run, and the
  // push sent is still one the ranker picks for the stored profile and event. A change after the claim
  // does not stop the send (like DELETE after the claim).
  // The claim's clock (read above, before ranking) is checked against the window. The time stored while
  // the push is in flight is never earlier than the run's start; once the Expo request returns, the time
  // read then replaces it (Codex push r3 F1). A claim reading earlier than the start shows the clock
  // went back (adversary ps11): the window is then checked from the earlier reading (it only blocks
  // more), and the push's time is stored conservatively below.
  const claim = env.DB.prepare(
    `INSERT OR IGNORE INTO pushes (token, event_id, push_id, sent_at, status)
     SELECT ?1, ?2, ?3, ?4, 'claimed'
     WHERE EXISTS (SELECT 1 FROM devices WHERE token = ?1 AND profile = ?7)
       AND EXISTS (SELECT 1 FROM events WHERE id = ?2 AND type IS ?8 AND observed_at IS ?9 AND subject IS ?10
                     AND evidence IS ?11 AND deadline IS ?12 AND requirements IS ?13 AND created_at IS ?14
                     AND (type <> 'opportunity' OR deadline IS NULL OR deadline > ?4))
       AND NOT ${blockedBy("?1", "?5", "?6")}`,
  );
  const col = (r: Record<string, unknown>, k: string) => (r[k] === undefined ? null : r[k]);
  const claimed = await env.DB.batch(planned.map((p) => claim.bind(p.token, p.eventId, p.pushId, at,
    new Date(claimRead - WINDOW_MS).toISOString(), new Date(claimRead - WINDOW_MS - MAX_RUN_MS).toISOString(), p.stored,
    ...["type", "observed_at", "subject", "evidence", "deadline", "requirements", "created_at"].map((k) => col(p.row, k)))));
  const won = planned.filter((_, i) => (claimed[i]?.meta.changes ?? 0) > 0);
  if (won.length === 0) return 0;

  // The latest clock reading this run has taken. The guarantee assumes the clock never goes back; any
  // reading in the run earlier than one before it shows it did, so when the request left is unknown
  // (Codex push r4 F1, adversary ps11).
  let latest = claimAt;
  // The claim statement may run in D1 later than the reading the phones were ranked at (Codex push r8 F1).
  // The clock is read again once it has returned, so the claim ran between the two readings, and each
  // claimed phone is ranked again at the later one over the same loaded events (its profile and chosen
  // event are as stored when the claim ran, which the claim checked). Only a phone whose push is still the
  // same event is sent, with the reasons of that later ranking. Scores are not monotone in time (an
  // opportunity's freshness falls while its deadline points rise), so the phone is also ranked at every
  // time between the two readings where any candidate's score changes slope or its eligibility changes
  // (ranker changePoints): between those points scores are linear, so the same push at all of them is the
  // same push at every instant between the readings, the claim's included (adversary ps20). A reading past
  // start + MAX_RUN_MS sends nothing (as above).
  const check = clock().getTime();
  wentBack ||= check < latest;
  latest = Math.max(latest, check);
  const checkAt = new Date(latest);
  const toSend: Planned[] = [];
  const released: Planned[] = [];
  // Each event's change points, computed once per run and only when some time lies between the two
  // readings (adversary ps21c, CPU).
  const points = new Map<Event, number[]>();
  const pointsOf = (e: Event) => { let c = points.get(e); if (!c) points.set(e, (c = changePoints(e))); return c; };
  let pointRanks = MAX_CHANGE_POINT_RANKS;
  for (const p of won) {
    let r;
    let same = latest <= now.getTime() + MAX_RUN_MS;
    try {
      if (same) {
        // Each point and the millisecond on either side: a step (becoming known, an age limit, a deadline)
        // is seen from both sides, so no segment's end is skipped. Only points of events that could be the
        // push somewhere between the readings (ranker pushCheckTimes).
        const inside = latest - claimAt > 1 ? pushCheckTimes(p.user, p.cands, claimAt, latest, pointsOf) : [];
        // The budget is charged for each ranking made, so a check that stops at its first mismatch leaves the
        // rest for the phones after it (adversary ps26).
        if (inside.length > pointRanks) same = false;
        if (same) for (const t of inside) {
          pointRanks--;
          if (rank(p.user, p.cands, new Date(t), { reasonsFor: "push" }).push?.id !== p.eventId) { same = false; break; }
        }
      }
      r = same ? rank(p.user, p.cands, checkAt, { reasonsFor: "push" }) : undefined;
    } catch { r = undefined; }
    if (!r || r.push?.id !== p.eventId) { released.push(p); continue; }
    const reason = r.reasons[p.eventId]?.[0] ?? "";
    toSend.push({ ...p, title: title(r.push), body: cutText(reason, 180) || title(r.push) });
  }
  // A claim not sent is taken back: nothing reached the phone, so it neither blocks the window nor marks
  // the event as pushed. If this fails the claims stay, blocking as for a run that crashed after claiming.
  if (released.length) {
    const unclaim = env.DB.prepare("DELETE FROM pushes WHERE token = ?1 AND event_id = ?2 AND push_id = ?3 AND status = 'claimed'");
    try { await env.DB.batch(released.map((p) => unclaim.bind(p.token, p.eventId, p.pushId))); }
    catch (e) { console.error("[push] releasing unsent claims failed:", (e as Error)?.name); }
  }
  if (toSend.length === 0) return 0;

  let accepted = 0, answered = 0;
  for (let i = 0; i < toSend.length; i += EXPO_BATCH) {
    const batch = toSend.slice(i, i + EXPO_BATCH);
    const out = await sendBatch(batch, fetchImpl);
    // Read after the request returned: never earlier than the real send (Codex push r3 F1). After a
    // backwards reading, the request left at most MAX_RUN_MS after the claim (the run ends by then), so
    // that is stored instead: the phone waits as for a run that crashed in flight (Codex push r4 F1).
    const read = clock().getTime();
    wentBack ||= read < latest;
    const doneAt = new Date(wentBack ? claimAt + MAX_RUN_MS : read).toISOString();
    latest = Math.max(latest, read);
    if (out?.some((o) => o.ok || o.usable)) answered++;
    const update = env.DB.prepare("UPDATE pushes SET status = ?3, ticket = ?4, sent_at = ?5 WHERE token = ?1 AND event_id = ?2");
    const stmts = batch.map((p, j) => {
      const o = out?.[j];
      if (o?.ok) accepted++;
      return update.bind(p.token, p.eventId, o?.ok ? "sent" : "failed", o ? (o.ok ? o.id : o.error) : "request failed", doneAt);
    });
    // A phone Expo says is gone is unregistered (its history stays, see unregister).
    for (const [j, o] of (out ?? []).entries()) {
      if (!o.ok && o.error === "DeviceNotRegistered") stmts.push(env.DB.prepare("DELETE FROM devices WHERE token = ?1").bind(batch[j]!.token));
    }
    await env.DB.batch(stmts);
  }
  // Expo gave no usable reply to any batch: the claims are already recorded as failed (never retried), and
  // the run is an error run, not "nothing to send" (adversary ps5; a reply with no valid ticket, Codex r1 F3).
  if (answered === 0) throw new UpstreamError("status");
  return accepted;
}
