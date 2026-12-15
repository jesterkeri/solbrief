import { cgGet } from "./coingecko";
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

const AGGREGATES: Record<string, string[]> = { day: ["1"], hour: ["1", "4", "12"], minute: ["1", "5", "15"] };
const TTL = { price: 60, ohlcv: 300, pool: 60 } as const;
// A failed upstream call is remembered this long, so clients retrying cannot hammer CoinGecko.
const FAILURE_TTL = 30;
const FAILURE_MARKER = "__upstream_failed__";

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
  const hit = await env.DB.prepare("SELECT body FROM cache WHERE key = ?1 AND expires_at > ?2").bind(key, now).first<{ body: string }>();
  if (hit?.body === FAILURE_MARKER) return err(502, "upstream unavailable");
  if (hit) return json(hit.body, 200, { "x-cache": "HIT", "cache-control": `public, max-age=${built.ttl}` });

  // Identical concurrent requests in this isolate share one upstream call.
  const pending = inFlight.get(key);
  if (pending) {
    const body = await pending;
    return body === null ? err(502, "upstream unavailable") : json(body, 200, { "x-cache": "SHARED", "cache-control": `public, max-age=${built.ttl}` });
  }
  const call = fetchAndCache(env, route, built, key, now, fetchImpl);
  inFlight.set(key, call);
  let body: string | null;
  try { body = await call; } finally { inFlight.delete(key); }
  return body === null ? err(502, "upstream unavailable") : json(body, 200, { "x-cache": "MISS", "cache-control": `public, max-age=${built.ttl}` });
}

const inFlight = new Map<string, Promise<string | null>>();

// Returns the response body, or null when upstream failed (the failure is cached briefly).
async function fetchAndCache(env: Env, route: string, built: Built, key: string, now: number, fetchImpl?: typeof fetch): Promise<string | null> {
  let body: string;
  try {
    body = JSON.stringify(await cgGet(env, built.path, built.params, fetchImpl));
  } catch (e) {
    console.error(`[proxy:${route}] upstream failed: ${(e as Error).message}`);
    try {
      await env.DB.prepare("INSERT INTO cache (key, body, expires_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3")
        .bind(key, FAILURE_MARKER, now + FAILURE_TTL).run();
    } catch { /* the failure is already being reported */ }
    return null;
  }
  try {
    await env.DB.prepare("INSERT INTO cache (key, body, expires_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3")
      .bind(key, body, now + built.ttl).run();
  } catch (e) {
    // Upstream answered; a cache write failure must not turn that into an error for the client.
    console.error(`[proxy:${route}] cache write failed: ${(e as Error)?.name}`);
  }
  return body;
}
