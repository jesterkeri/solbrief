import { collectDiscovery } from "./collectors/discovery";
import { collectLiquidity } from "./collectors/liquidity";
import { collectNpm } from "./collectors/npm";
import { collectPrices } from "./collectors/prices";
import { collectSuperteam } from "./collectors/superteam";
import { runCollector } from "./runner";
import { groupAt, type Group } from "./schedule";
import type { Env } from "./types";

// The account's 5 Free-plan cron triggers are all used by other Workers, so the collectors are driven by
// a Durable Object alarm instead, which uses no cron slot. One Ticker object sets an alarm for the next
// 5-minute mark; each alarm first sets the next one (so the chain survives a failed run), then runs the
// one collector group src/schedule.ts names for that tick. Every alarm is its own invocation.
// Any request to the Worker arms the alarm if none is set, so a broken chain restarts on the next request.
export const TICK_MS = 5 * 60_000;
export const TICKER_NAME = "collectors";

// The next 5-minute mark strictly after `now`.
export const nextTick = (now: number) => Math.floor(now / TICK_MS) * TICK_MS + TICK_MS;

export async function runGroup(env: Env, group: Group | null): Promise<void> {
  switch (group) {
    case "market":
      await Promise.all([runCollector(env, "prices", () => collectPrices(env)), runCollector(env, "liquidity", () => collectLiquidity(env))]);
      break;
    case "superteam":
      await runCollector(env, "superteam", () => collectSuperteam(env));
      break;
    case "npm":
      await runCollector(env, "npm", () => collectNpm(env));
      break;
    case "discovery":
      await runCollector(env, "discovery", () => collectDiscovery(env));
      break;
  }
}

export class Ticker {
  constructor(private readonly state: DurableObjectState, private readonly env: Env) {}

  // Arms the alarm if none is set; answers with the next run time.
  async fetch(_req: Request): Promise<Response> {
    let next = await this.state.storage.getAlarm();
    if (next === null) {
      next = nextTick(Date.now());
      await this.state.storage.setAlarm(next);
    }
    return Response.json({ nextRun: new Date(next).toISOString() });
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    await this.state.storage.setAlarm(nextTick(now));
    await runGroup(this.env, groupAt(now)); // runCollector never throws
  }
}

// Arms the ticker (if needed) and returns its next run time, or null when it cannot be reached.
export async function ensureTicker(env: Env): Promise<string | null> {
  if (!env.TICKER) return null;
  try {
    const stub = env.TICKER.get(env.TICKER.idFromName(TICKER_NAME));
    const r = await stub.fetch("https://ticker/ensure");
    const body = (await r.json()) as { nextRun?: unknown };
    return typeof body.nextRun === "string" ? body.nextRun : null;
  } catch {
    return null;
  }
}
