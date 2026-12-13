import { collectDiscovery } from "./collectors/discovery";
import { collectLiquidity } from "./collectors/liquidity";
import { collectNpm } from "./collectors/npm";
import { collectPrices } from "./collectors/prices";
import { collectSuperteam } from "./collectors/superteam";
import { EVENT_TYPES } from "./config";
import { parseRegistration, parseToken, readJson, register, unregister } from "./devices";
import { handleProxy } from "./proxy";
import { sendPushes } from "./push";
import { runCollector } from "./runner";
import { rowToEvent } from "./store";
import type { Env } from "./types";

const J = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });

const MAX_LIMIT = 100, DEFAULT_LIMIT = 50;

export function parseEventsQuery(q: URLSearchParams): { since?: string; type?: string; limit: number; after?: number } | null {
  for (const k of q.keys()) if (!["since", "type", "limit", "after"].includes(k) || q.getAll(k).length > 1) return null;
  const out: { since?: string; type?: string; limit: number; after?: number } = { limit: DEFAULT_LIMIT };
  const after = q.get("after");
  if (after !== null) {
    if (!/^\d{1,15}$/.test(after)) return null;
    out.after = Number(after);
  }
  const since = q.get("since");
  if (since !== null) {
    if (since.length > 40 || !/^\d{4}-\d{2}-\d{2}/.test(since)) return null;
    const d = new Date(since);
    if (Number.isNaN(d.getTime())) return null;
    out.since = d.toISOString();
    // Offsets can push a valid input past year 9999 (+010000-...), which would sort before every row.
    if (!/^\d{4}-/.test(out.since)) return null;
  }
  const type = q.get("type");
  if (type !== null) {
    if (!(EVENT_TYPES as readonly string[]).includes(type)) return null;
    out.type = type;
  }
  const limit = q.get("limit");
  if (limit !== null) {
    if (!/^\d{1,3}$/.test(limit)) return null;
    const n = Number(limit);
    if (n < 1 || n > MAX_LIMIT) return null;
    out.limit = n;
  }
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/devices") {
      if (req.method !== "POST" && req.method !== "DELETE") return J({ error: "method not allowed" }, 405, { allow: "POST, DELETE" });
      try {
        const body = await readJson(req);
        if (req.method === "DELETE") {
          const token = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 ? parseToken((body as { token?: unknown }).token) : null;
          if (!token) return J({ error: "bad request" }, 400);
          await unregister(env, token);
          return J({ ok: true });
        }
        const r = parseRegistration(body);
        if (!r) return J({ error: "bad request" }, 400);
        return (await register(env, r, new Date())) === "registered" ? J({ ok: true }) : J({ error: "full" }, 503);
      } catch (e) {
        console.error("[devices] failed:", (e as Error)?.name);
        return J({ error: "internal error" }, 500);
      }
    }
    if (req.method !== "GET") return J({ error: "method not allowed" }, 405, { allow: "GET" });
    try {
      if (url.pathname === "/health") {
        await env.DB.prepare("SELECT 1").first();
        return J({ ok: true, time: new Date().toISOString(), coingeckoKeyConfigured: !!env.COINGECKO_API_KEY });
      }
      if (url.pathname === "/events") {
        const p = parseEventsQuery(url.searchParams);
        if (!p) return J({ error: "bad request" }, 400);
        const where: string[] = [], args: unknown[] = [];
        // since = stored at or after (created_at), so a poller never misses an event with an older original time.
        if (p.since) { where.push("created_at >= ?"); args.push(p.since); }
        if (p.type) { where.push("type = ?"); args.push(p.type); }
        // Polling: `after` = the largest `seq` already seen. seq is SQLite's rowid, assigned in commit
        // order by D1's single writer, so rows never appear behind a cursor and paging never sticks.
        if (p.after !== undefined) { where.push("rowid > ?"); args.push(p.after); }
        const order = p.after !== undefined ? "rowid ASC" : "observed_at DESC, id";
        const sql = `SELECT rowid AS seq, * FROM events ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT ?`;
        const rows = await env.DB.prepare(sql).bind(...args, p.limit).all();
        return J({ events: rows.results.map(rowToEvent), count: rows.results.length }, 200, { "cache-control": "public, max-age=30" });
      }
      const m = /^\/coingecko\/([a-z]+)$/.exec(url.pathname);
      if (m) return handleProxy(env, m[1]!, url);
      return J({ error: "not found" }, 404);
    } catch (e) {
      console.error("[fetch] failed:", (e as Error)?.name);
      return J({ error: "internal error" }, 500);
    }
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // One cron expression per collector group: each invocation gets its own subrequest budget.
    switch (controller.cron) {
      case "*/15 * * * *":
        ctx.waitUntil(Promise.all([runCollector(env, "prices", () => collectPrices(env)), runCollector(env, "liquidity", () => collectLiquidity(env))]));
        break;
      case "7 * * * *":
        ctx.waitUntil(runCollector(env, "superteam", () => collectSuperteam(env)));
        break;
      case "23 */6 * * *":
        ctx.waitUntil(runCollector(env, "npm", () => collectNpm(env)));
        break;
      case "*/20 * * * *":
        ctx.waitUntil(runCollector(env, "discovery", () => collectDiscovery(env)));
        break;
      case "5,35 * * * *":
        // The real clock, read at the start and again at the claim: the 30-minute window is between real
        // sends, so a run that starts late cannot send close to the next one (Codex push r2 F1). A phone
        // pushed at 12:05:03 may be skipped by a run starting at 12:35:01; its next alert waits for 13:05.
        ctx.waitUntil(runCollector(env, "push", () => sendPushes(env, () => new Date())));
        break;
      default:
        console.error("[scheduled] unknown cron");
    }
  },
} satisfies ExportedHandler<Env>;
