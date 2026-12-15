import { STARTER_TOKENS, WATCHED_PACKAGES } from "./config";
import { rank, type UserProfile } from "./ranker";
import { rowToEvent } from "./store";
import type { Env, Event } from "./types";

// GET /brief: the ranked brief for one profile, as the app shows it. The profile travels in the query
// (the app keeps it on the phone; nothing is stored here). Every value is checked against fixed bounds,
// and anything unknown or out of bounds is a 400, so the ranker only ever sees a profile it can use.
//
//   token=JUP            a followed token (repeat, at most 20)
//   hold=BONK:500        a holding in USD (repeat, at most 20)
//   skill=Video          a skill as Superteam names it (repeat, at most 30, 1 to 50 characters)
//   region=Nigeria       where the user is based (at most 50 characters)
//   pkg=@solana/kit:2    a watched package and the major the user's repo declares (repeat, at most 5)
//   replay=1             rank the fixed sample batch of 11 Dec at 14:05 UTC instead of stored events
//
// The response lists at most MAX_ITEMS events, the push first, each with the reasons it is there.
export const MAX_ITEMS = 30;
const MAX_MARKET = 300, MAX_OTHER = 300;
const SYMBOL = /^[A-Za-z0-9]{1,20}$/;
const HOUR = 3_600_000;
const text = (s: string, max: number) => s.trim() === s && s.length >= 1 && s.length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(s);

export type BriefQuery = { profile: UserProfile; replay: boolean };

export function parseBriefQuery(q: URLSearchParams): BriefQuery | null {
  const keys = ["token", "hold", "skill", "region", "pkg", "replay"];
  for (const k of q.keys()) if (!keys.includes(k)) return null;
  const tokens = q.getAll("token"), holds = q.getAll("hold"), skills = q.getAll("skill"), pkgs = q.getAll("pkg");
  if (tokens.length > 20 || holds.length > 20 || skills.length > 30 || pkgs.length > WATCHED_PACKAGES.length) return null;
  if (q.getAll("region").length > 1 || q.getAll("replay").length > 1) return null;
  if (!tokens.every((t) => SYMBOL.test(t)) || !skills.every((s) => text(s, 50))) return null;
  const holdings: Record<string, number> = Object.create(null);
  for (const h of holds) {
    const m = /^([A-Za-z0-9]{1,20}):(\d{1,12}(?:\.\d{1,2})?)$/.exec(h);
    if (!m) return null;
    holdings[m[1]!] = Number(m[2]);
  }
  const declaredPackages: Record<string, number> = Object.create(null);
  for (const p of pkgs) {
    const i = p.lastIndexOf(":");
    const name = p.slice(0, i), major = p.slice(i + 1);
    if (i < 1 || !(WATCHED_PACKAGES as readonly string[]).includes(name) || !/^\d{1,3}$/.test(major)) return null;
    declaredPackages[name] = Number(major);
  }
  const region = q.get("region");
  if (region !== null && !text(region, 50)) return null;
  const replay = q.get("replay");
  if (replay !== null && replay !== "1") return null;
  return {
    profile: { followedTokens: [...new Set(tokens)], followedPools: [], holdings, skills: [...new Set(skills)], ...(region ? { region } : {}), declaredPackages, pushedEventIds: [] },
    replay: replay === "1",
  };
}

// Events the brief can show at `now`: market moves of the last week, SDK majors and listings with no
// deadline of the last two weeks, and every listing whose deadline is still ahead. Newest first, capped
// separately (one query): collectors store every price bucket and every withdrawal, most below the
// ranker's bar, so one shared cap let a busy market week push open listings out (adversary br2). With `tokens`
// (the followed and held ones) only their market events are read: the ranker drops every other one, and a busy
// pool elsewhere must not push the event of an alert out of the brief it opens (adversary alert-tap).
export async function loadBriefEvents(env: Env, now: Date, tokens?: string[]): Promise<Event[]> {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = now.getTime();
  const rows = await env.DB.prepare(
    `SELECT * FROM (SELECT * FROM events WHERE type IN ('price_move', 'liquidity_withdrawal') AND observed_at > ?2
                       AND (?6 IS NULL OR lower(trim(CASE WHEN json_valid(subject) THEN json_extract(subject, '$.token') END)) IN (SELECT value FROM json_each(?6)))
                     ORDER BY observed_at DESC, id LIMIT ?4)
     UNION ALL
     SELECT * FROM (SELECT * FROM events WHERE (type = 'sdk_major' AND observed_at > ?3)
                       OR (type = 'opportunity' AND ((deadline IS NULL AND observed_at > ?3) OR deadline > ?1))
                     ORDER BY observed_at DESC, id LIMIT ?5)`,
  ).bind(iso(t), iso(t - 7 * 24 * HOUR), iso(t - 14 * 24 * HOUR), MAX_MARKET, MAX_OTHER,
    tokens ? JSON.stringify(tokens.map((t) => t.toLowerCase())) : null).all();
  return rows.results.map((r) => rowToEvent(r as Record<string, unknown>));
}

// Demo replay (Joshua, 12 Dec: a MUST on the app card): a fixed batch of four sample events on 11 Dec,
// ranked by the real engine at a fixed 14:05 UTC, so judges get the same result on any day. Sample data,
// labelled as such in the response and in the app; no transaction signature or link is invented for it.
export const REPLAY_NOW = "2026-12-11T14:05:00.000Z";
const jup = STARTER_TOKENS.find((s) => s.symbol === "JUP")!;
export const REPLAY_EVENTS: Event[] = [
  { id: "sample_sdk_kit3", type: "sdk_major", observedAt: "2026-12-11T08:30:00.000Z", subject: { pkg: "@solana/kit" },
    evidence: { source: "npm", major: 3, version: "3.0.0" } },
  { id: "sample_bounty_video", type: "opportunity", observedAt: "2026-12-11T09:15:00.000Z", deadline: "2026-12-12T10:00:00.000Z",
    subject: { listingSlug: "sample-60-second-explainer-video" },
    evidence: { source: "superteam", title: "60-second explainer video for a Solana wallet", listingType: "bounty", rewardAmount: 1500, rewardToken: "USDC" },
    requirements: { skills: ["Content", "Video"], region: ["Nigeria"] } },
  { id: "sample_bonk_up", type: "price_move", observedAt: "2026-12-11T11:40:00.000Z", subject: { token: "BONK" },
    evidence: { source: "coingecko", pctMove: 18 } },
  { id: "sample_jup_withdrawal", type: "liquidity_withdrawal", observedAt: "2026-12-11T14:02:00.000Z", subject: { token: "JUP", pool: jup.pool },
    evidence: { source: "coingecko", amountUsd: 1_200_000 } },
];

export type BriefItem = { event: Event; reasons: string[]; push: boolean };
export type Brief = { now: string; sample: boolean; push: string | null; runnerUp?: string; items: BriefItem[] };

export function buildBrief(profile: UserProfile, events: Event[], now: Date, sample: boolean): Brief {
  const r = rank(profile, events, now, { reasonsFor: { first: MAX_ITEMS } });
  const items = r.feed.slice(0, MAX_ITEMS).map((e) => ({ event: e, reasons: r.reasons[e.id] ?? [], push: e.id === r.push?.id }));
  return { now: now.toISOString(), sample, push: r.push?.id ?? null, ...(r.runnerUp ? { runnerUp: r.runnerUp } : {}), items };
}
