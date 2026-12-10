import { cgGet } from "../coingecko";
import { STARTER_TOKENS } from "../config";
import { eventId } from "../id";
import { insertEvents } from "../store";
import type { Env, Event } from "../types";
import { isoOrUndefined } from "../values";

// Endpoint: GET /simple/price?ids=..&vs_currencies=usd&include_24hr_change=true (all paid plans)
// https://docs.coingecko.com/reference/simple-price.md
// Response: { "<id>": { "usd": n, "usd_24h_change": n|null } }  (null if the price is stale)
const WINDOW_MS = 6 * 3600 * 1000;

// Event id key: coingeckoId + start of the 6h UTC window. One row per token per window; the first
// observation in a window is kept (insert-or-ignore). Thresholds belong to the ranker.
export async function parsePriceMoves(json: unknown, now: Date): Promise<Event[]> {
  const out: Event[] = [];
  const windowStart = new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS).toISOString();
  const obj = (json && typeof json === "object" ? json : {}) as Record<string, { usd?: unknown; usd_24h_change?: unknown; last_updated_at?: unknown }>;
  for (const t of STARTER_TOKENS) {
    const r = obj[t.coingeckoId];
    if (!r || typeof r.usd_24h_change !== "number" || typeof r.usd !== "number") continue;
    // last_updated_at is unix seconds; if missing or absurd, the observation time is when we fetched it.
    const upd = (typeof r.last_updated_at === "number" && isoOrUndefined(r.last_updated_at * 1000)) || now.toISOString();
    out.push({
      id: await eventId("pm", t.coingeckoId, windowStart),
      type: "price_move",
      observedAt: upd,
      subject: { token: t.symbol },
      evidence: { source: "coingecko", pctMove: r.usd_24h_change, priceUsd: r.usd, windowStart,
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
