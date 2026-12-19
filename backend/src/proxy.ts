import { cgGet, UpstreamError } from "./coingecko";
import { NETWORK, PRICE_TOKENS, STARTER_TOKENS } from "./config";
import type { Env } from "./types";

// Allowlist: the only CoinGecko routes the app can reach. Anything else is 404.
// Upstream paths are built here from validated values; the client never supplies a path.
//   /coingecko/price  -> GET /simple/price                                         (all paid plans)
//        https://docs.coingecko.com/reference/simple-price.md
//   /coingecko/ohlcv  -> GET /onchain/networks/solana/pools/{pool}/ohlcv/{tf}      (all paid plans)
//        https://docs.coingecko.com/reference/pool-ohlcv-contract-address.md
//   /coingecko/pool   -> GET /onchain/networks/solana/pools/{pool}                 (all paid plans)
//        https://docs.coingecko.com/reference/pool-address.md
//   /coingecko/trending -> GET /onchain/networks/solana/trending_pools             (all paid plans; only page 11 and up needs Analyst)
//        https://docs.coingecko.com/reference/trending-pools-network.md
//   /coingecko/movers   -> GET /coins/markets, category solana-ecosystem           (all paid plans)
//        https://docs.coingecko.com/reference/coins-markets.md

const AGGREGATES: Record<string, string[]> = { day: ["1"], hour: ["1", "4", "12"], minute: ["1", "5", "15"] };
const TTL = { price: 60, ohlcv: 300, pool: 60, trending: 300, movers: 300 } as const;
// A failed upstream call is remembered this long, so clients retrying cannot hammer CoinGecko.
const FAILURE_TTL = 30;
const FAILURE_MARKER = "__upstream_failed__";
// One refresh of a key at a time across every Worker isolate: the isolate that takes the key's lease row in D1
// makes the call. The lease is never released early, so even if the answer cannot be stored there is at most
// one call per key in this many seconds.
const LEASE = FAILURE_TTL;
// An upstream call takes at most 8 s (coingecko.ts), with a little more to start it.
const CALL_MAX = 10;
// What the others do meanwhile: give an answer that ran out this recently (it carries its own reading time), or
// look again until the refresh is stored (an upstream call takes at most 8 s).
const STALE_OK = 300;
const WAIT_MS = 400;
const WAITS = 22;

type Built = { path: string; params: Record<string, string>; ttl: number };
export class BadRequest extends Error {}

export function buildUpstream(route: string, q: URLSearchParams): Built {
  const allowedKeys = (keys: string[]) => {
    for (const k of q.keys()) if (!keys.includes(k)) throw new BadRequest("unknown parameter");
    for (const k of keys) if (q.getAll(k).length > 1) throw new BadRequest("repeated parameter");
  };
  const pool = () => {
    const p = q.get("pool") ?? "";
    if (!STARTER_TOKENS.some((t) => t.pool === p)) throw new BadRequest("pool not tracked");
    return p;
  };
  switch (route) {
    case "price": {
      allowedKeys(["ids"]);
      const allowed = new Set(PRICE_TOKENS.map((t) => t.coingeckoId));
      const ids = [...new Set((q.get("ids") ?? "").split(",").filter(Boolean))].sort();
      if (ids.length === 0 || ids.length > allowed.size || !ids.every((i) => allowed.has(i))) throw new BadRequest("bad ids");
      return { path: "/simple/price", params: { ids: ids.join(","), vs_currencies: "usd", include_24hr_change: "true", include_last_updated_at: "true" }, ttl: TTL.price };
    }
    case "ohlcv": {
      // No client-chosen limit: every distinct parameter set is its own cache entry and upstream call,
      // so the app gets a fixed 100 candles and the whole route has at most 7 keys per pool.
      allowedKeys(["pool", "timeframe", "aggregate"]);
      const p = pool();
      const tf = q.get("timeframe") ?? "hour";
      const agg = AGGREGATES[tf];
      if (!agg) throw new BadRequest("bad timeframe");
      const aggregate = q.get("aggregate") ?? "1";
      if (!agg.includes(aggregate)) throw new BadRequest("bad aggregate");
      return { path: `/onchain/networks/${NETWORK}/pools/${p}/ohlcv/${tf}`, params: { aggregate, limit: "100" }, ttl: TTL.ohlcv };
    }
    case "pool": {
      allowedKeys(["pool"]);
      return { path: `/onchain/networks/${NETWORK}/pools/${pool()}`, params: {}, ttl: TTL.pool };
    }
    // The Discover tab's two lists. No parameter at all, so each is one cache key and all phones share one call per TTL.
    case "trending": {
      allowedKeys([]);
      return { path: `/onchain/networks/${NETWORK}/trending_pools`, params: { duration: "24h" }, ttl: TTL.trending };
    }
    case "movers": {
      allowedKeys([]);
      return { path: "/coins/markets", params: { vs_currency: "usd", category: "solana-ecosystem", order: "market_cap_desc", per_page: "100", page: "1", price_change_percentage: "24h" }, ttl: TTL.movers };
    }
    default:
      throw new BadRequest("not found");
  }
}

const json = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "content-type": "application/json", ...extra } });
const err = (status: number, msg: string) => json(JSON.stringify({ error: msg }), status);

export async function handleProxy(env: Env, route: string, url: URL, fetchImpl?: typeof fetch): Promise<Response> {
  let built: Built;
  try { built = buildUpstream(route, url.searchParams); }
  catch (e) { return e instanceof BadRequest && e.message === "not found" ? err(404, "not found") : err(400, "bad request"); }

  // Any allowed ids are answered from the one full list, so all phones together cost one call a minute.
  if (route === "price") built.params.ids = PRICE_TOKENS.map((t) => t.coingeckoId).sort().join(",");
  const key = built.path + "?" + new URLSearchParams(built.params).toString();
  const now = Math.floor(Date.now() / 1000);
  // A phone must not keep prices: an answer read again from its HTTP cache would look newer than it is (Codex prices r3 F1).
  const ttl = route === "price" ? 0 : built.ttl;
  const hit = await cached(env, key, now);
  if (hit !== null) return answer(hit, "HIT", ttl);

  // Identical concurrent requests in this isolate share one refresh.
  const pending = inFlight.get(key);
  if (pending) {
    const { body, state } = await pending;
    return answer(body, state === "STALE" ? state : "SHARED", ttl);
  }
  const call = refresh(env, route, built, key, now, fetchImpl);
  inFlight.set(key, call);
  try {
    const { body, state } = await call;
    return answer(body, state, ttl);
  } finally { inFlight.delete(key); }
}

function answer(body: string | null, state: State, ttl: number): Response {
  if (body === null || body === FAILURE_MARKER) return err(502, "upstream unavailable");
  return json(body, 200, { "x-cache": state, "cache-control": state === "STALE" || ttl === 0 ? "no-store" : `public, max-age=${ttl}` });
}

type State = "HIT" | "MISS" | "SHARED" | "STALE";
type Refreshed = { body: string | null; state: State };
const inFlight = new Map<string, Promise<Refreshed>>();

const cached = async (env: Env, key: string, after: number) =>
  (await env.DB.prepare("SELECT body FROM cache WHERE key = ?1 AND expires_at > ?2").bind(key, after).first<{ body: string }>())?.body ?? null;

// This isolate's lease when it alone may call upstream for this key now, or null. Any doubt is a no: the quota comes
// first. None is given while a fresh answer is stored, or when D1 took so long to say yes that the call could outlast
// the lease and run beside the next one (Codex prices r2 F1).
async function takeLease(env: Env, key: string, now: number): Promise<string | null> {
  const lease = crypto.randomUUID();
  try {
    const r = await env.DB.prepare(
      `INSERT INTO cache (key, body, expires_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM cache WHERE key = ?5 AND expires_at > ?4)
       ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3 WHERE cache.expires_at <= ?4`,
    ).bind(`lease:${key}`, lease, now + LEASE, now, key).run();
    return r.meta?.changes === 1 && Date.now() / 1000 < now + LEASE - CALL_MAX ? lease : null;
  } catch (e) {
    console.error(`[proxy] lease failed: ${(e as Error)?.name}`);
    return null;
  }
}

// Stores an answer, unless another isolate has taken the key over since: its answer is newer.
const store = (env: Env, key: string, body: string, expires: number, lease: string) =>
  env.DB.prepare(
    `INSERT INTO cache (key, body, expires_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM cache WHERE key = ?4 AND body = ?5)
     ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3`,
  ).bind(key, body, expires, `lease:${key}`, lease).run();

async function refresh(env: Env, route: string, built: Built, key: string, now: number, fetchImpl?: typeof fetch): Promise<Refreshed> {
  const lease = await takeLease(env, key, now);
  if (lease) return { body: await fetchAndCache(env, route, built, key, now, lease, fetchImpl), state: "MISS" };
  const stale = await cached(env, key, now - STALE_OK);
  if (stale !== null && stale !== FAILURE_MARKER) return { body: stale, state: "STALE" };
  for (let i = 0; i < WAITS; i++) {
    await new Promise((r) => setTimeout(r, WAIT_MS));
    const body = await cached(env, key, now);
    if (body !== null) return { body, state: "SHARED" };
  }
  return { body: null, state: "MISS" };
}

// An answer of which the app could read no row is not kept for the success TTL: it is a failed call, remembered only
// FAILURE_TTL, so Try again reaches CoinGecko again soon (Codex discover r1 F6). The tests mirror the app's parsers
// (discover-api.ts); an empty list counts too, as neither list is ever really empty.
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const figure = (v: unknown) => {
  const n = typeof v === "string" && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()) ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const text = (v: unknown) => typeof v === "string" && v.trim() !== "";
const READABLE: Partial<Record<string, (json: unknown) => boolean>> = {
  // Same address rule as the app's poolAddress (app/src/features/brief/data/discover-api.ts): the address attribute
  // and the resource id less "solana_", trimmed; either alone, or both when they agree. An id that is only the prefix,
  // or two that disagree, name no pool (Discover adversary r9, Codex discover r2 N2 and N7).
  trending: (j) => obj(j) && Array.isArray(j.data) && j.data.some((r) => {
    if (!obj(r) || !obj(r.attributes) || !text(r.attributes.name)) return false;
    const own = typeof r.attributes.address === "string" ? r.attributes.address.trim() : "";
    const id = typeof r.id === "string" ? r.id.trim() : "";
    const fromId = id.startsWith("solana_") ? id.slice("solana_".length) : "";
    return (own && fromId && own !== fromId ? "" : own || fromId) !== "";
  }),
  movers: (j) => Array.isArray(j) && j.some((c) => {
    if (!obj(c) || !text(c.id) || !text(c.symbol) || !text(c.name)) return false;
    const change = figure(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h);
    const volume = figure(c.total_volume);
    // -0 is a negative amount too small for a number (Codex discover r4, 7).
    return change !== null && change >= -100 && volume !== null && volume >= 0 && !Object.is(volume, -0);
  }),
};

// Returns the response body, or null when upstream failed (the failure is cached briefly).
async function fetchAndCache(env: Env, route: string, built: Built, key: string, now: number, lease: string, fetchImpl?: typeof fetch): Promise<string | null> {
  let body: string;
  try {
    const json = await cgGet(env, built.path, built.params, fetchImpl);
    // An error can come with status 200; it is not an answer to keep (Codex prices r2 F7).
    if (typeof json !== "object" || json === null || "error" in json || "errors" in json || "status" in json) throw new UpstreamError("parse");
    if (READABLE[route] && !READABLE[route]!(json)) throw new UpstreamError("parse");
    // JSON.stringify writes -0 as 0, which would turn a negative amount too small for a number ("-1e-400") into a
    // valid $0 for the app; "-0" keeps its sign, and the app reads it as the negative it is (Codex discover r3, 10).
    // Discover's two lists only: the other routes' readers take numbers alone.
    body = READABLE[route] ? JSON.stringify(json, (_k, v) => (Object.is(v, -0) ? "-0" : v)) : JSON.stringify(json);
  } catch (e) {
    console.error(`[proxy:${route}] upstream failed: ${(e as Error).message}`);
    try {
      await store(env, key, FAILURE_MARKER, now + FAILURE_TTL, lease);
    } catch { /* the failure is already being reported */ }
    return null;
  }
  try {
    await store(env, key, body, now + built.ttl, lease);
  } catch (e) {
    // Upstream answered; a cache write failure must not turn that into an error for the client.
    console.error(`[proxy:${route}] cache write failed: ${(e as Error)?.name}`);
  }
  return body;
}
