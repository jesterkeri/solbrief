import { collectDiscovery } from "./collectors/discovery";
import { collectLiquidity } from "./collectors/liquidity";
import { collectNpm } from "./collectors/npm";
import { collectPrices } from "./collectors/prices";
import { collectSuperteam } from "./collectors/superteam";
import { sendPushes } from "./push";
import { sendReleasePushes } from "./release";
import { runCollector } from "./runner";
import { groupAt, type Group } from "./schedule";
import type { Env } from "./types";

// The account's 5 Free-plan cron triggers are all used by other Workers, so the collectors are driven by
// a Durable Object alarm instead, which uses no cron slot. One Ticker object sets an alarm for the next
// 5-minute mark; each alarm first sets the next one (so the chain survives a failed run), then runs the
// one collector group src/schedule.ts names for that tick, and only then marks the tick done. Every alarm is its own invocation. A late alarm
// catches up on the ticks it missed (at most an hour of them), one per invocation.
// Any request to the Worker arms the alarm if none is set, so a broken chain restarts on the next request.
export const TICK_MS = 5 * 60_000;
export const TICKER_NAME = "collectors";
const DUE_KEY = "due";
const TRIES_KEY = "tries"; // { tick, n }: how many invocations have started that tick
// A tick whose invocation is killed every time is given up after this many starts, so it cannot re-fire
// at once for an hour (adversary ticker3).
export const MAX_TRIES = 3;
const ENSURE_TIMEOUT_MS = 2_000;
// A late alarm catches up on the ticks it missed, one per invocation, but never more than the last hour of
// them; older ones are skipped and logged (Codex ticker r1 F1).
export const MAX_CATCHUP_TICKS = 12;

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
    case "push":
      // The real clock, never the tick: a late or repeated tick checks each phone's 30-minute window against
      // the time it really sends, and an event already sent to a phone is never sent to it again (push.ts).
      // A new-version alert first, so it takes the phone's 30-minute slot; its own run, so a failure there never
      // stops the event alerts (release.ts).
      await runCollector(env, "release", () => sendReleasePushes(env, () => new Date()));
      await runCollector(env, "push", () => sendPushes(env, () => new Date()));
      break;
  }
}

// The tick to run now, given the stored `due`: `due` itself, even when it is already past, so a late alarm
// does not skip the group of a tick it slept through. The next alarm is then that tick + 5 min; an alarm
// set in the past fires again straight away, so missed ticks run back to back, each in its own invocation.
// Only the last MAX_CATCHUP_TICKS ticks are kept; older ones are skipped and logged (adversary ticker2).
export function catchUpFrom(due: number, now: number): number {
  const oldest = Math.floor(now / TICK_MS) * TICK_MS - (MAX_CATCHUP_TICKS - 1) * TICK_MS;
  if (due >= oldest) return due;
  console.warn(`ticker: ${(oldest - due) / TICK_MS} missed ticks older than an hour were skipped`);
  return oldest;
}

export class Ticker {
  constructor(private readonly state: DurableObjectState, private readonly env: Env) {}

  // Arms the alarm if none is set; answers with the next run time.
  async fetch(_req: Request): Promise<Response> {
    let next = await this.state.storage.getAlarm();
    if (next === null) {
      // A chain that broke resumes at the tick it was waiting for, so ticks of the last hour still run.
      const stored = await this.state.storage.get<number>(DUE_KEY);
      const now = Date.now();
      next = typeof stored === "number" ? catchUpFrom(stored, now) : nextTick(now);
      await this.arm(next);
    }
    return Response.json({ nextRun: new Date(next).toISOString() });
  }

  // The tick each alarm was set for is stored beside it, so a late or early delivery still runs that tick's
  // group, once, and the next alarm is always the tick after it (adversary ticker), even if that is past.
  async alarm(): Promise<void> {
    const now = Date.now();
    const stored = await this.state.storage.get<number>(DUE_KEY);
    // No stored tick (none was ever armed by this code): take the nearest 5-minute mark.
    const due = catchUpFrom(typeof stored === "number" ? stored : Math.round(now / TICK_MS) * TICK_MS, now);
    // The next alarm is set first, so the chain survives a failed run, but "due" keeps naming this tick
    // until its group has finished (Codex ticker r2 F1). If the invocation is killed before then, the next
    // alarm finds this tick still stored and runs it again, then the tick after it straight away; a tick
    // started MAX_TRIES times without finishing is skipped. The cost of a kill mid-group is a rerun; collectors write events with INSERT OR IGNORE on a
    // deterministic id, so a repeat adds no duplicate event, only repeated outside requests.
    // The count is keyed to its tick, so a count left by another tick (a partly applied write) never applies.
    const rec = await this.state.storage.get<{ tick: number; n: number }>(TRIES_KEY);
    const tries = rec && rec.tick === due && typeof rec.n === "number" ? rec.n : 0;
    if (tries >= MAX_TRIES) {
      console.warn(`ticker: tick ${new Date(due).toISOString()} was started ${tries} times without finishing; skipped`);
      await this.done(due);
      return;
    }
    await Promise.all([
      this.state.storage.put(DUE_KEY, due),
      this.state.storage.put(TRIES_KEY, { tick: due, n: tries + 1 }),
      this.state.storage.setAlarm(due + TICK_MS),
    ]);
    await runGroup(this.env, groupAt(due)); // runCollector never throws
    await this.done(due);
  }

  // Marks `due` finished (or given up): the stored tick moves on. Its start count is left behind, keyed to it.
  private done(due: number): Promise<unknown> {
    return Promise.all([this.state.storage.put(DUE_KEY, due + TICK_MS), this.state.storage.setAlarm(due + TICK_MS)]);
  }

  // Both writes are issued with no await between them, so the Durable Object commits them together.
  private arm(at: number): Promise<unknown> {
    return Promise.all([this.state.storage.put(DUE_KEY, at), this.state.storage.setAlarm(at)]);
  }
}

// Arms the ticker (if needed) and returns its next run time, or null when it cannot be reached or does not
// answer within 2 seconds, so /health never hangs on it (adversary ticker).
export async function ensureTicker(env: Env): Promise<string | null> {
  if (!env.TICKER) return null;
  const ask = (async () => {
    const stub = env.TICKER!.get(env.TICKER!.idFromName(TICKER_NAME));
    const r = await stub.fetch("https://ticker/ensure");
    const body = (await r.json()) as { nextRun?: unknown };
    return typeof body.nextRun === "string" ? body.nextRun : null;
  })().catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ENSURE_TIMEOUT_MS); });
  try {
    return await Promise.race([ask, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
