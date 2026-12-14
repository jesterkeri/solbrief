import { describe, expect, it } from "vitest";
import { groupAt } from "../src/schedule";

const DAY = Date.UTC(2026, 11, 15);
const ticks = Array.from({ length: 288 }, (_, i) => DAY + i * 5 * 60_000);

describe("one cron: a late tick still runs its own group", () => {
  it("a tick delivered 30 to 59 seconds after its minute names its own group, never another or none", () => {
    const bad: string[] = [];
    for (const t of ticks) {
      for (const late of [30_000, 45_000, 59_999]) {
        const got = groupAt(t + late);
        if (got !== groupAt(t)) bad.push(`${new Date(t).toISOString().slice(11, 16)} +${late / 1000}s -> ${got} (want ${groupAt(t)})`);
      }
    }
    expect(bad).toEqual([]);
  });
});
