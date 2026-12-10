import { cgGet } from "./coingecko";
import { NETWORK, STARTER_TOKENS } from "./config";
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
      const allowed = new Set(STARTER_TOKENS.map((t) => t.coingeckoId));
      const ids = [...new Set((q.get("ids") ?? "").split(",").filter(Boolean))].sort();
      if (ids.length === 0 || ids.length > allowed.size || !ids.every((i) => allowed.has(i))) throw new BadRequest("bad ids");
      return { path: "/simple/price", params: { ids: ids.join(","), vs_currencies: "usd", include_24hr_change: "true", include_last_updated_at: "true" }, ttl: TTL.price };
    }
    case "ohlcv": {
      allowedKeys(["pool", "timeframe", "aggregate", "limit"]);
      const p = pool();
      const tf = q.get("timeframe") ?? "hour";
      const agg = AGGREGATES[tf];
      if (!agg) throw new BadRequest("bad timeframe");
      const aggregate = q.get("aggregate") ?? "1";
      if (!agg.includes(aggregate)) throw new BadRequest("bad aggregate");
      const limitRaw = q.get("limit") ?? "100";
      if (!/^\d{1,3}$/.test(limitRaw) || Number(limitRaw) < 1 || Number(limitRaw) > 200) throw new BadRequest("bad limit");
      return { path: `/onchain/networks/${NETWORK}/pools/${p}/ohlcv/${tf}`, params: { aggregate, limit: String(Number(limitRaw)) }, ttl: TTL.ohlcv };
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

  const key = built.path + "?" + new URLSearchParams(built.params).toString();
  const now = Math.floor(Date.now() / 1000);
  const hit = await env.DB.prepare("SELECT body FROM cache WHERE key = ?1 AND expires_at > ?2").bind(key, now).first<{ body: string }>();
  if (hit) return json(hit.body, 200, { "x-cache": "HIT", "cache-control": `public, max-age=${built.ttl}` });

  try {
    const data = await cgGet(env, built.path, built.params, fetchImpl);
    const body = JSON.stringify(data);
    await env.DB.prepare("INSERT INTO cache (key, body, expires_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3")
      .bind(key, body, now + built.ttl).run();
    return json(body, 200, { "x-cache": "MISS", "cache-control": `public, max-age=${built.ttl}` });
  } catch (e) {
    console.error(`[proxy:${route}] upstream failed: ${(e as Error).message}`);
    return err(502, "upstream unavailable");
  }
}
