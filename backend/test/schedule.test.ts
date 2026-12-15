import { describe, expect, it } from "vitest";
import { groupAt } from "../src/schedule";

const DAY = Date.UTC(2026, 11, 15);
const ticks = Array.from({ length: 288 }, (_, i) => DAY + i * 5 * 60_000);

describe("one cron trigger runs each collector group as often as before", () => {
  it("over a day: market 96 times, superteam 24, npm 4, discovery 72, push 72; at most one group per tick", () => {
    const n: Record<string, number> = {};
    for (const t of ticks) {
      const g = groupAt(t);
      if (g) n[g] = (n[g] ?? 0) + 1;
    }
    expect(n).toEqual({ market: 96, superteam: 24, npm: 4, discovery: 72, push: 72 });
  });
  it("a tick fired up to 29 seconds late still names its own group", () => {
    for (const t of ticks) expect(groupAt(t + 29_000)).toBe(groupAt(t));
  });
  it("npm runs at 00:25, 06:25, 12:25 and 18:25 UTC", () => {
    const at = ticks.filter((t) => groupAt(t) === "npm").map((t) => new Date(t).toISOString().slice(11, 16));
    expect(at).toEqual(["00:25", "06:25", "12:25", "18:25"]);
  });
  it("the push sender runs at :10, :35 and :50, so a phone sent one alert can get the next within 45 minutes", () => {
    const at = ticks.filter((t) => groupAt(t) === "push");
    expect(at.slice(0, 3).map((t) => new Date(t).toISOString().slice(11, 16))).toEqual(["00:10", "00:35", "00:50"]);
    // From any push tick, the first later one outside the 30-minute window is at most 45 minutes away.
    for (const t of at.slice(0, -3)) expect(at.find((x) => x - t >= 30 * 60_000)! - t).toBeLessThanOrEqual(45 * 60_000);
  });
});
