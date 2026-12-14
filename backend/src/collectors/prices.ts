import { cgGet } from "../coingecko";
import { STARTER_TOKENS } from "../config";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined, numberOrUndefined } from "../values";

// Endpoint: GET /simple/price?ids=..&vs_currencies=usd&include_24hr_change=true (all paid plans)
// https://docs.coingecko.com/reference/simple-price.md
// Response: { "<id>": { "usd": n, "usd_24h_change": n|null } }  (null if the price is stale)
const WINDOW_MS = 6 * 3600 * 1000;
const BUCKET_PCT = 4;

// Signed size bucket of a 24h move: 0 for |pct| < 4, then +-1, +-2, ... per 4 points.
export function moveBucket(pct: number): number {
  return Math.sign(pct) * Math.floor(Math.abs(pct) / BUCKET_PCT);
}

// Event id key: coingeckoId + start of the 6h UTC window the reading was taken in (its last_updated_at,
// not when we fetched it) + move bucket. One row per token per window per size bucket; the first
// observation in each is kept (insert-or-ignore). The same reading fetched again in a later window keeps
// its id, so it is never pushed twice (adversary rk41). Thresholds belong to the ranker.
export async function parsePriceMoves(json: unknown, now: Date): Promise<Event[]> {
  const out: Event[] = [];
  const obj = (json && typeof json === "object" ? json : {}) as Record<string, { usd?: unknown; usd_24h_change?: unknown; last_updated_at?: unknown }>;
  for (const t of STARTER_TOKENS) {
    const r = obj[t.coingeckoId];
    const pct = numberOrUndefined(r?.usd_24h_change);
    const usd = numberOrUndefined(r?.usd);
    if (!r || typeof r.usd_24h_change !== "number" || typeof r.usd !== "number" || pct === undefined || usd === undefined) continue;
    // A price at or below zero, or a 24h fall beyond -100%, cannot be real: skip it, never store it.
    if (usd <= 0 || pct < -100) continue;
    // last_updated_at is unix seconds. Absent: the observation time is when we fetched it. Present but
    // unreadable (null included), or more than 5 minutes in the future: the reading is skipped, never restamped as now
    // (adversary rk35; the same rule as an event with an unreadable or future time).
    // Only an absent field is missing; a present null is unreadable (Codex ranker r7 F1). The future
    // bound is checked against this run's own time, never a second clock reading (Codex ranker r7 F2).
    const upd = r.last_updated_at === undefined ? now.toISOString()
      : typeof r.last_updated_at === "number" ? isoOrUndefined(r.last_updated_at * 1000, "observed", now.getTime()) : undefined;
    if (upd === undefined) continue;
    const windowStart = new Date(Math.floor(Date.parse(upd) / WINDOW_MS) * WINDOW_MS).toISOString();
    out.push({
      // A move that grows into a bigger 4-point bucket within the window is a new event, so a 9%
      // move after a 1% first sample is not lost to insert-or-ignore.
      id: await eventId("pm", t.coingeckoId, windowStart, moveBucket(pct)),
      type: "price_move",
      observedAt: upd,
      subject: { token: t.symbol },
      evidence: { source: "coingecko", pctMove: pct, priceUsd: usd, windowStart,
        url: `https://www.coingecko.com/en/coins/${t.coingeckoId}` },
    });
  }
  return out;
}

export async function collectPrices(env: Env): Promise<number> {
  const json = await cgGet(env, "/simple/price", {
    ids: STARTER_TOKENS.map((t) => t.coingeckoId).join(","),
    vs_currencies: "usd",
    include_24hr_change: "true",
    include_last_updated_at: "true",
  });
  const events = await parsePriceMoves(json, new Date());
  // Upstream answered but held no usable price for any tracked token: a failure, not "0 new events".
  if (events.length === 0) throw new Error("no usable price data for any tracked token");
  return insertEvents(env, events);
}
