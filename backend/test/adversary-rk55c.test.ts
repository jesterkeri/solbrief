import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// Adversary pass rk55c. Spec: "Every reason shown to a user must be true of the event" (the ranker says "It
// closes in N days" from the stored deadline) and the standing goal "a value the source changes between two
// reads". The collector keeps stored deadlines current from the list ("Keep deadlines current for rows we
// already hold"), and "a deadline more than 2 years ahead is treated as unreadable and stored as no
// deadline". A listing that had a deadline and later has none (the list says deadline: null) or one beyond
// 2 years keeps its old stored deadline, so the ranker keeps saying it closes soon and then drops it, while
// the listing is open. Payload shapes are the ones the collector reads (list item {slug,status,deadline},
// detail {slug,status,type,title,skills,deadline}).
const NOW = new Date("2026-12-13T00:07:00Z");
async function twoRuns(secondDeadline: unknown): Promise<string | null> {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { db, raw } = makeD1();
  const env = { DB: db } as unknown as Env;
  let deadline: unknown = "2026-12-16T00:00:00.000Z";
  vi.stubGlobal("fetch", async (u: string) => {
    const url = new URL(u);
    if (url.pathname === "/api/hackathon") return new Response(JSON.stringify([{ slug: "open-ended", status: "OPEN", deadline }]));
    if (url.pathname.includes("/details/")) return new Response(JSON.stringify({ slug: "open-ended", status: "OPEN", type: "hackathon", title: "Open ended", skills: [{ skills: "Rust" }], deadline }));
    return new Response("[]");
  });
  vi.setSystemTime(NOW);
  await collectSuperteam(env);
  expect((raw.prepare("SELECT deadline FROM events").get() as { deadline: string }).deadline).toBe("2026-12-16T00:00:00.000Z");
  deadline = secondDeadline;
  vi.setSystemTime(new Date(NOW.getTime() + 3_600_000));
  await collectSuperteam(env);
  return (raw.prepare("SELECT deadline FROM events").get() as { deadline: string | null }).deadline;
}

describe("rk55c a known listing whose deadline the source removed or moved past 2 years keeps its old deadline", () => {
  it("list deadline null: the stored deadline is cleared, not left at the old date", async () => {
    expect(await twoRuns(null)).toBeNull();
  });
  it("list deadline 3 years ahead (unreadable, stored as no deadline): the old date is not kept", async () => {
    expect(await twoRuns("2029-12-13T00:00:00.000Z")).toBeNull();
  });
});

// Controls added with the fix: a missing field or a value that is not a date keeps the stored deadline, and
// a moved but readable deadline replaces it.
describe("rk55c controls", () => {
  it("list deadline absent: the stored deadline is kept", async () => {
    expect(await twoRuns(undefined)).toBe("2026-12-16T00:00:00.000Z");
  });
  it("list deadline not a date: the stored deadline is kept", async () => {
    expect(await twoRuns("soon")).toBe("2026-12-16T00:00:00.000Z");
  });
  it("list deadline moved within 2 years: the new date is stored", async () => {
    expect(await twoRuns("2027-01-20T00:00:00.000Z")).toBe("2027-01-20T00:00:00.000Z");
  });
});
