import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CRON, groupAt } from "../src/schedule";

const DAY = Date.UTC(2026, 11, 15);
const ticks = Array.from({ length: 288 }, (_, i) => DAY + i * 5 * 60_000);

describe("one cron trigger runs each collector group as often as before", () => {
  it("over a day: market 96 times, superteam 24, npm 4, discovery 72; at most one group per tick", () => {
    const n: Record<string, number> = {};
    for (const t of ticks) {
      const g = groupAt(t);
      if (g) n[g] = (n[g] ?? 0) + 1;
    }
    expect(n).toEqual({ market: 96, superteam: 24, npm: 4, discovery: 72 });
  });
  it("a tick fired up to 29 seconds late still names its own group", () => {
    for (const t of ticks) expect(groupAt(t + 29_000)).toBe(groupAt(t));
  });
  it("npm runs at 00:25, 06:25, 12:25 and 18:25 UTC", () => {
    const at = ticks.filter((t) => groupAt(t) === "npm").map((t) => new Date(t).toISOString().slice(11, 16));
    expect(at).toEqual(["00:25", "06:25", "12:25", "18:25"]);
  });
  it("wrangler.toml declares exactly the one trigger the handler accepts", () => {
    const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
    const crons = [...toml.matchAll(/^crons\s*=\s*\[(.*)\]/gm)].map((m) => m[1]!.trim());
    expect(crons).toEqual([JSON.stringify(CRON)]);
  });
});

const calls: string[] = [];
vi.mock("../src/runner", () => ({ runCollector: async (_env: unknown, name: string) => void calls.push(name) }));

describe("the scheduled handler", () => {
  it("runs the group for the tick, and nothing for an unknown cron", async () => {
    const { default: worker } = await import("../src/index");
    const run = async (cron: string, t: number) => {
      calls.length = 0;
      const waits: Promise<unknown>[] = [];
      await worker.scheduled({ cron, scheduledTime: t } as ScheduledController, {} as never, { waitUntil: (p: Promise<unknown>) => waits.push(p) } as never);
      await Promise.all(waits);
      return [...calls];
    };
    expect(await run(CRON, DAY)).toEqual(["prices", "liquidity"]);
    expect(await run(CRON, DAY + 5 * 60_000)).toEqual(["superteam"]);
    expect(await run(CRON, DAY + 25 * 60_000)).toEqual(["npm"]);
    expect(await run(CRON, DAY + 20 * 60_000)).toEqual(["discovery"]);
    expect(await run(CRON, DAY + 10 * 60_000)).toEqual([]);
    expect(await run("*/15 * * * *", DAY)).toEqual([]);
  });
});
