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
// Token checker (any Solana token, so these three have an open key space: see OPEN_BUDGET below):
//   /coingecko/token     -> GET /onchain/networks/solana/tokens/{address}?include=top_pools  (all paid plans)
//        https://docs.coingecko.com/reference/token-data-contract-address.md
//   /coingecko/tokeninfo -> GET /onchain/networks/solana/tokens/{address}/info               (all paid plans; holders in beta)
//        https://docs.coingecko.com/reference/token-info-contract-address.md
//   /coingecko/search    -> GET /onchain/search/pools?query=..&network=solana&include=base_token,quote_token (all paid)
//        https://docs.coingecko.com/reference/search-pools.md
//   /coingecko/chart     -> GET /onchain/networks/solana/pools/{pool}/ohlcv/hour, 4 h candles for 7 days, priced in
//                           the checked token (token=<address>)                                         (all paid plans)
//        https://docs.coingecko.com/reference/pool-ohlcv-contract-address.md
//   /coingecko/holders     -> GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10 (Analyst and above)
//        https://docs.coingecko.com/reference/top-token-holders-token-address.md
//   /coingecko/holderchart -> GET /onchain/networks/solana/tokens/{address}/holders_chart?days=30 (Analyst and above)
//        https://docs.coingecko.com/reference/token-holders-chart-token-address.md
// Discover (no parameters, so one cache key each):
//   /coingecko/trending -> GET /onchain/networks/solana/trending_pools             (all paid plans; only page 11 and up needs Analyst)
//        https://docs.coingecko.com/reference/trending-pools-network.md
//   /coingecko/movers   -> GET /coins/markets, category solana-ecosystem           (all paid plans)
//        https://docs.coingecko.com/reference/coins-markets.md
//   holders and holderchart answer 403 "not on plan" while CoinGecko refuses them for the key's plan (remembered PLAN_TTL).

const AGGREGATES: Record<string, string[]> = {
  day: ["1"],
  hour: ["1", "4", "12"],
  minute: ["1", "5", "15"],
};
const TTL = {
  price: 60,
  ohlcv: 300,
  pool: 60,
  token: 60,
  tokeninfo: 900,
  search: 300,
  chart: 900,
  holders: 900,
  holderchart: 3600,
  trending: 300,
  movers: 300,
} as const;
// A failed upstream call is remembered this long, so clients retrying cannot hammer CoinGecko.
const FAILURE_TTL = 30;
const FAILURE_MARKER = "__upstream_failed__";
// Open routes only: CoinGecko does not know the token (remembered NOT_FOUND_TTL), or the budget is spent (BUSY_TTL).
const NOT_FOUND_MARKER = "__not_found__";
const BUSY_MARKER = "__busy__";
// A route the key's plan does not include (CoinGecko's error code 10005, "Plan Restricted"): remembered, so it is not
// asked every time. A bad key or a blocked request (401 or 403 without that code) is an ordinary failure, retried soon,
// never an hour of "not on plan" (Codex token r1, 7).
const PLAN_MARKER = "__not_on_plan__";
const NOT_FOUND_TTL = 300;
const BUSY_TTL = 10;
const PLAN_TTL = 3600;
// The refusal is the key's plan, not one token's: one row for every plan-only route and token (adversary r2).
const PLAN_KEY = "plan:refused";
const isMarker = (b: string) =>
  b === FAILURE_MARKER ||
  b === NOT_FOUND_MARKER ||
  b === BUSY_MARKER ||
  b === PLAN_MARKER;
// The open routes take any token or query, so anyone could make every request a new cache key. Their upstream calls
// share a budget per minute and per day (one counter row each in D1, across isolates); past it the answer is 429.
// 3,000 a day is at most 93,000 calls in a 31-day month, well inside a paid plan's monthly credits beside the
// collectors. A first look at a token costs up to seven calls (token, info, chart, holders, holder chart, and the
// look-alike searches for its symbol and its name), so the minute allows about four new tokens; the day is the cap that
// protects the plan.
export const OPEN_BUDGET = { perMinute: 30, perDay: 3000 } as const;
// Rows that ran out this long ago are deleted a few at a time after an open-route call, so the table cannot grow forever.
const PRUNE_AFTER = 3600;
const PRUNE_ROWS = 50;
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

type Built = {
  path: string;
  params: Record<string, string>;
  ttl: number;
  open?: boolean;
  plan?: boolean;
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
// A Solana address: base58 that decodes to exactly 32 bytes.
export function isSolanaAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  let n = 0n;
  for (const ch of s) n = n * 58n + BigInt(B58.indexOf(ch));
  let bytes = 0;
  for (; n > 0n; n >>= 8n) bytes++;
  for (const ch of s) {
    if (ch !== "1") break;
    bytes++;
  }
  return bytes === 32;
}
// A name or symbol to search for: trimmed, one space between words, lower case, a leading $ dropped. An address is kept as typed.
// A name or symbol to search: any name a token can have, with an apostrophe, an ampersand or an emoji (adversary r11).
// Invisible characters (controls, zero-width and bidi marks, lone surrogates) are dropped, letters given one spelling
// (NFC, the phone's rule too: adversary r18), spaces collapsed, leading $ signs dropped,
// letters lower-cased, and a name longer than MAX_QUERY_CHARS is searched by its start. Refused only when under 2
// characters are left, or nothing but ASCII punctuation. It travels as one encoded query value, never as URL syntax.
export const MAX_QUERY_CHARS = 64;
const visible = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0;
  return !(
    c < 0x20 ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0xad ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x206f) ||
    c === 0xfeff ||
    (c >= 0xd800 && c <= 0xdfff) ||
    // The rest of Unicode's default-ignorable characters, drawn as nothing, and the Hangul fillers, drawn as blanks
    // (adversary r18): U+034F, U+061C, U+115F-1160, U+17B4-17B5, U+180B-180F, U+3164, variation selectors, U+FFA0,
    // U+FFF0-FFF8, U+1BCA0-1BCA3, U+1D173-1D17A and the tag characters.
    c === 0x034f ||
    c === 0x061c ||
    (c >= 0x115f && c <= 0x1160) ||
    (c >= 0x17b4 && c <= 0x17b5) ||
    (c >= 0x180b && c <= 0x180f) ||
    c === 0x3164 ||
    (c >= 0xfe00 && c <= 0xfe0f) ||
    c === 0xffa0 ||
    (c >= 0xfff0 && c <= 0xfff8) ||
    (c >= 0x1bca0 && c <= 0x1bca3) ||
    (c >= 0x1d173 && c <= 0x1d17a) ||
    (c >= 0xe0000 && c <= 0xe0fff)
  );
};
export function searchQuery(raw: string): string | null {
  const t = [...raw].filter(visible).join("").normalize("NFC").trim().replace(/\s+/g, " ");
  if (isSolanaAddress(t)) return t;
  // Every leading "$" goes, with any space after it, so what this returns gives the same answer again: the phone
  // sends its own normal form, which is normalised here once more (adversary r17).
  const q = [...t.replace(/^[$\s]+/, "").toLowerCase()]
    .slice(0, MAX_QUERY_CHARS)
    .join("")
    .trim();
  // At least 2 letters or numbers, as the README says: "A!" is one (Codex token r2, 10).
  return (q.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2 ? q : null;
}
export class BadRequest extends Error {}

export function buildUpstream(route: string, q: URLSearchParams): Built {
  const allowedKeys = (keys: string[]) => {
    for (const k of q.keys())
      if (!keys.includes(k)) throw new BadRequest("unknown parameter");
    for (const k of keys)
      if (q.getAll(k).length > 1) throw new BadRequest("repeated parameter");
  };
  const pool = () => {
    const p = q.get("pool") ?? "";
    if (!STARTER_TOKENS.some((t) => t.pool === p))
      throw new BadRequest("pool not tracked");
    return p;
  };
  switch (route) {
    case "price": {
      allowedKeys(["ids"]);
      const allowed = new Set(PRICE_TOKENS.map((t) => t.coingeckoId));
      const ids = [
        ...new Set((q.get("ids") ?? "").split(",").filter(Boolean)),
      ].sort();
      if (
        ids.length === 0 ||
        ids.length > allowed.size ||
        !ids.every((i) => allowed.has(i))
      )
        throw new BadRequest("bad ids");
      return {
        path: "/simple/price",
        params: {
          ids: ids.join(","),
          vs_currencies: "usd",
          include_24hr_change: "true",
          include_last_updated_at: "true",
        },
        ttl: TTL.price,
      };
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
      return {
        path: `/onchain/networks/${NETWORK}/pools/${p}/ohlcv/${tf}`,
        params: { aggregate, limit: "100" },
        ttl: TTL.ohlcv,
      };
    }
    case "pool": {
      allowedKeys(["pool"]);
      return {
        path: `/onchain/networks/${NETWORK}/pools/${pool()}`,
        params: {},
        ttl: TTL.pool,
      };
    }
    case "token":
    case "tokeninfo":
    case "holders":
    case "holderchart": {
      allowedKeys(["address"]);
      const a = q.get("address") ?? "";
      if (!isSolanaAddress(a)) throw new BadRequest("bad address");
      const t = `/onchain/networks/${NETWORK}/tokens/${a}`;
      if (route === "token")
        return {
          path: t,
          params: { include: "top_pools" },
          ttl: TTL.token,
          open: true,
        };
      if (route === "tokeninfo")
        return {
          path: `${t}/info`,
          params: {},
          ttl: TTL.tokeninfo,
          open: true,
        };
      if (route === "holders")
        return {
          path: `${t}/top_holders`,
          params: { holders: "10" },
          ttl: TTL.holders,
          open: true,
          plan: true,
        };
      return {
        path: `${t}/holders_chart`,
        params: { days: "30" },
        ttl: TTL.holderchart,
        open: true,
        plan: true,
      };
    }
    case "chart": {
      allowedKeys(["pool", "token"]);
      const p = q.get("pool") ?? "";
      const t = q.get("token") ?? "";
      if (!isSolanaAddress(p) || !isSolanaAddress(t))
        throw new BadRequest("bad address");
      // 42 closed candles of 4 hours = 7 days, and the newest one, still open, which the app leaves out (Codex token r3,
      // 4); empty intervals filled, so the candles are evenly spaced.
      const params = {
        aggregate: "4",
        limit: "43",
        currency: "usd",
        token: t,
        include_empty_intervals: "true",
      };
      return {
        path: `/onchain/networks/${NETWORK}/pools/${p}/ohlcv/hour`,
        params,
        ttl: TTL.chart,
        open: true,
      };
    }
    case "search": {
      allowedKeys(["query"]);
      const query = searchQuery(q.get("query") ?? "");
      if (!query) throw new BadRequest("bad query");
      return {
        path: "/onchain/search/pools",
        // Both sides of each pool, so a token found only as the quote side is a result too (Codex token r1, 4).
        params: { query, network: NETWORK, include: "base_token,quote_token", page: "1" },
        ttl: TTL.search,
        open: true,
      };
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

const json = (
  body: string,
  status: number,
  extra: Record<string, string> = {},
) =>
  new Response(body, {
    status,
    headers: { "content-type": "application/json", ...extra },
  });
const err = (status: number, msg: string) =>
  json(JSON.stringify({ error: msg }), status);

export async function handleProxy(
  env: Env,
  route: string,
  url: URL,
  fetchImpl?: typeof fetch,
): Promise<Response> {
  let built: Built;
  try {
    built = buildUpstream(route, url.searchParams);
  } catch (e) {
    return e instanceof BadRequest && e.message === "not found"
      ? err(404, "not found")
      : err(400, "bad request");
  }

  // Any allowed ids are answered from the one full list, so all phones together cost one call a minute.
  if (route === "price")
    built.params.ids = PRICE_TOKENS.map((t) => t.coingeckoId)
      .sort()
      .join(",");
  const key = built.path + "?" + new URLSearchParams(built.params).toString();
  const now = Math.floor(Date.now() / 1000);
  // A phone must not keep prices: an answer read again from its HTTP cache would look newer than it is (Codex prices r3 F1).
  const ttl = route === "price" ? 0 : built.ttl;
  const hit = await cachedRow(env, key, now);
  // A saved answer says when it was read, like a fresh one: a 4-hour candle still open then is not closed by the time
  // it is served (Codex token r3, 4).
  if (hit !== null)
    return answer(hit.body, "HIT", ttl, hit.expires_at - built.ttl);
  if (built.plan && (await cached(env, PLAN_KEY, now)) !== null)
    return answer(PLAN_MARKER, "HIT", ttl);

  // Identical concurrent requests in this isolate share one refresh.
  const pending = inFlight.get(key);
  if (pending) {
    const { body, state, readAt } = await pending;
    return answer(body, state === "STALE" ? state : "SHARED", ttl, readAt);
  }
  const call = refresh(env, route, built, key, now, fetchImpl);
  inFlight.set(key, call);
  try {
    const { body, state, readAt } = await call;
    return answer(body, state, ttl, readAt);
  } finally {
    inFlight.delete(key);
  }
}

function answer(
  body: string | null,
  state: State,
  ttl: number,
  readAt?: number,
): Response {
  if (body === NOT_FOUND_MARKER)
    return json(JSON.stringify({ error: "token not found" }), 404, {
      "cache-control": "no-store",
    });
  if (body === PLAN_MARKER)
    return json(JSON.stringify({ error: "not on plan" }), 403, {
      "cache-control": "no-store",
    });
  if (body === BUSY_MARKER)
    return json(JSON.stringify({ error: "busy" }), 429, {
      "cache-control": "no-store",
      "retry-after": String(BUSY_TTL * 3),
    });
  if (body === null || body === FAILURE_MARKER)
    return err(502, "upstream unavailable");
  return json(body, 200, {
    "x-cache": state,
    // Every answer says when it was read from CoinGecko (unix seconds): one that ran out is never shown as fresh (Codex
    // token r1, 8), and one served from the cache is judged at its read, not when it reached the phone (Codex token r3, 4).
    ...(readAt !== undefined ? { "x-read-at": String(readAt) } : {}),
    "cache-control":
      state === "STALE" || ttl === 0 ? "no-store" : `public, max-age=${ttl}`,
  });
}

type State = "HIT" | "MISS" | "SHARED" | "STALE";
type Refreshed = { body: string | null; state: State; readAt?: number };
const inFlight = new Map<string, Promise<Refreshed>>();

// A live cache row, with its expiry: answers are stored with expires_at = read time + ttl (fetchAndCache).
const cachedRow = async (env: Env, key: string, after: number) =>
  (await env.DB.prepare(
    "SELECT body, expires_at FROM cache WHERE key = ?1 AND expires_at > ?2",
  )
    .bind(key, after)
    .first<{ body: string; expires_at: number }>()) ?? null;
const cached = async (env: Env, key: string, after: number) =>
  (await cachedRow(env, key, after))?.body ?? null;

// This isolate's lease when it alone may call upstream for this key now, or null. Any doubt is a no: the quota comes
// first. None is given while a fresh answer is stored, or when D1 took so long to say yes that the call could outlast
// the lease and run beside the next one (Codex prices r2 F1).
async function takeLease(
  env: Env,
  key: string,
  now: number,
): Promise<string | null> {
  const lease = crypto.randomUUID();
  try {
    const r = await env.DB.prepare(
      `INSERT INTO cache (key, body, expires_at) SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM cache WHERE key = ?5 AND expires_at > ?4)
       ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3 WHERE cache.expires_at <= ?4`,
    )
      .bind(`lease:${key}`, lease, now + LEASE, now, key)
      .run();
    return r.meta?.changes === 1 && Date.now() / 1000 < now + LEASE - CALL_MAX
      ? lease
      : null;
  } catch (e) {
    console.error(`[proxy] lease failed: ${(e as Error)?.name}`);
    return null;
  }
}

// Stores an answer, unless another isolate has taken the key over since: its answer is newer.
const store = (
  env: Env,
  key: string,
  body: string,
  expires: number,
  lease: string,
) =>
  env.DB.prepare(
    `INSERT INTO cache (key, body, expires_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM cache WHERE key = ?4 AND body = ?5)
     ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3`,
  )
    .bind(key, body, expires, `lease:${key}`, lease)
    .run();

async function refresh(
  env: Env,
  route: string,
  built: Built,
  key: string,
  now: number,
  fetchImpl?: typeof fetch,
): Promise<Refreshed> {
  const lease = await takeLease(env, key, now);
  if (lease) {
    // Pruning runs on every open-route refresh, called or refused, so lookups over budget cannot outgrow it.
    if (built.open) await prune(env, now);
    if (built.open && !(await takeBudget(env))) {
      // Others asking meanwhile get the 429 too. No call was made, so the lease is given back: a retry once the
      // marker has run out asks the budget again instead of waiting on a lease that guards nothing (adversary r1).
      try {
        await store(env, key, BUSY_MARKER, now + BUSY_TTL, lease);
      } catch {
        /* the 429 still goes out */
      }
      try {
        await env.DB.prepare("DELETE FROM cache WHERE key = ?1 AND body = ?2")
          .bind(`lease:${key}`, lease)
          .run();
      } catch {
        /* the lease runs out by itself */
      }
      return { body: BUSY_MARKER, state: "MISS" };
    }
    // Pruning and the budget are D1 writes too: when they were slow enough that the call could outlive the lease,
    // another isolate may take the key while it runs, so no call is made (adversary r20). The answer is then what
    // anyone without the lease gets.
    if (Date.now() / 1000 < now + LEASE - CALL_MAX) {
      // Dated when the call goes out, after those writes, not when the request arrived: a candle that closed while
      // D1 was slow had closed by the read (adversary r38). The saved copy is dated the same way.
      const readAt = Math.floor(Date.now() / 1000);
      return {
        body: await fetchAndCache(env, route, built, key, readAt, lease, fetchImpl),
        readAt,
        state: "MISS",
      };
    }
  }
  const stale = await env.DB.prepare(
    "SELECT body, expires_at FROM cache WHERE key = ?1 AND expires_at > ?2",
  )
    .bind(key, now - STALE_OK)
    .first<{ body: string; expires_at: number }>();
  if (stale && !isMarker(stale.body))
    return {
      body: stale.body,
      // Stored with expires_at = read time + ttl (fetchAndCache).
      readAt: stale.expires_at - built.ttl,
      // A row still fresh was stored by another request between the cache look and the lease: it is that request's
      // new answer, shared, not a saved copy that could not be refreshed (adversary r43).
      state: stale.expires_at > now ? "SHARED" : "STALE",
    };
  for (let i = 0; i < WAITS; i++) {
    await new Promise((r) => setTimeout(r, WAIT_MS));
    const row = await cachedRow(env, key, now);
    if (row !== null)
      return {
        body: row.body,
        readAt: row.expires_at - built.ttl,
        state: "SHARED",
      };
  }
  return { body: null, state: "MISS" };
}

// One upstream call from the open routes' budget, or false when this minute's or this day's is spent. Any doubt is a no.
// The minute counts the calendar minute before it too: any 60 seconds lie within two calendar minutes, so no 60
// seconds hold more than perMinute calls (adversary r2: 30 at 12:00:59 and 30 at 12:01:00 all went out). The day is
// the calendar day. Each counter row lives one span past its own, so the minute before is still there to read.
// The slot is the minute the call goes out in, read now, not when the request arrived: a request slowed by D1 must
// not count its call in a minute that is already over (adversary r6).
async function takeBudget(env: Env): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  try {
    for (const [span, limit, sliding] of [
      [60, OPEN_BUDGET.perMinute, true],
      [86400, OPEN_BUDGET.perDay, false],
    ] as const) {
      const slot = Math.floor(now / span);
      const prev = sliding
        ? `COALESCE((SELECT CAST(body AS INTEGER) FROM cache WHERE key = ?4), 0)`
        : "0";
      const r = await env.DB.prepare(
        `INSERT INTO cache (key, body, expires_at) SELECT ?1, '1', ?2 WHERE ${prev} < ?3
         ON CONFLICT(key) DO UPDATE SET body = CAST(CAST(body AS INTEGER) + 1 AS TEXT) WHERE CAST(cache.body AS INTEGER) + ${prev} < ?3`,
      )
        .bind(
          `budget:${span}:${slot}`,
          (slot + 1) * span + span,
          limit,
          ...(sliding ? [`budget:${span}:${slot - 1}`] : []),
        )
        .run();
      if (r.meta?.changes !== 1) return false;
    }
    // A write slowed past the minute's end counted this call in a minute that is over, where the new minute's calls
    // never saw it: refused, and the count it took is only stricter (adversary r14).
    return Math.floor(Date.now() / 60_000) === Math.floor(now / 60);
  } catch (e) {
    console.error(`[proxy] budget failed: ${(e as Error)?.name}`);
    return false;
  }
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
async function fetchAndCache(
  env: Env,
  route: string,
  built: Built,
  key: string,
  now: number,
  lease: string,
  fetchImpl?: typeof fetch,
): Promise<string | null> {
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
    // An open route asking about a token CoinGecko does not have gets a 404: that is an answer, not a failure.
    if (
      built.open &&
      e instanceof UpstreamError &&
      e.kind === "status" &&
      e.status === 404
    ) {
      try {
        await store(env, key, NOT_FOUND_MARKER, now + NOT_FOUND_TTL, lease);
      } catch {
        /* still answered */
      }
      return NOT_FOUND_MARKER;
    }
    if (
      built.plan &&
      e instanceof UpstreamError &&
      e.kind === "status" &&
      (e.status === 401 || e.status === 403) &&
      planRestricted(e.body)
    ) {
      try {
        await store(env, key, PLAN_MARKER, now + PLAN_TTL, lease);
      } catch {
        /* still answered */
      }
      try {
        await env.DB.prepare(
          "INSERT INTO cache (key, body, expires_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET body=?2, expires_at=?3",
        )
          .bind(PLAN_KEY, PLAN_MARKER, now + PLAN_TTL)
          .run();
      } catch {
        /* the token's own marker still holds */
      }
      return PLAN_MARKER;
    }
    console.error(`[proxy:${route}] upstream failed: ${(e as Error).message}`);
    try {
      await store(env, key, FAILURE_MARKER, now + FAILURE_TTL, lease);
    } catch {
      /* the failure is already being reported */
    }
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

// CoinGecko's own code for an endpoint the plan does not include (docs.coingecko.com/docs/errors-and-rate-limits,
// read 2026-12-20): 10005, "Plan Restricted". Read from the error answer's status block, or its top level.
export function planRestricted(body: string | undefined): boolean {
  try {
    // CoinGecko has sent the code at the top level, under status, and under error.status (adversary r31).
    const j = JSON.parse(body ?? "") as {
      error?: { status?: { error_code?: unknown } };
      error_code?: unknown;
      status?: { error_code?: unknown };
    };
    return (
      Number(
        j?.status?.error_code ?? j?.error?.status?.error_code ?? j?.error_code,
      ) === 10005
    );
  } catch {
    return false;
  }
}

async function prune(env: Env, now: number): Promise<void> {
  try {
    await env.DB.prepare(
      "DELETE FROM cache WHERE key IN (SELECT key FROM cache WHERE expires_at < ?1 LIMIT ?2)",
    )
      .bind(now - PRUNE_AFTER, PRUNE_ROWS)
      .run();
  } catch {
    /* pruning is housekeeping */
  }
}
