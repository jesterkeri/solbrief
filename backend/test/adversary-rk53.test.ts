import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// Adversary pass rk53. Spec (brief, stated rules rk45, rk47c, rk48c): details go to listings not yet stored
// and "every listing within those bounds is stored over later runs". Standing goal: a clock that jumps or
// differs between runs. One run whose clock is a year ahead has a detail call fail; the skip it leaves
// ("failed", retried after 3 hours) must not outlive the real clock's 3 hours. Payloads are constructed
// with the shapes the collector reads (list item {slug,status}, detail {slug,status,type,title,skills}).
describe("rk53 a retry time written by a run with a wrong clock does not hide a listing for a year", () => {
  it("a skip written while the clock was one year ahead is retried 3 hours after the real clock's next run", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    let detailOk = false;
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify([{ slug: "late-one", status: "OPEN" }]));
      if (url.pathname.includes("/details/")) {
        if (!detailOk) return new Response("{}", { status: 500 });
        return new Response(JSON.stringify({ slug: "late-one", status: "OPEN", type: "hackathon", title: "Late one", skills: [{ skills: "Rust" }] }));
      }
      return new Response("[]");
    });
    // Run 1: the clock reads one year ahead; the detail call fails.
    vi.setSystemTime(new Date("2027-12-13T00:07:00Z"));
    await collectSuperteam(env).catch(() => undefined);
    expect((raw.prepare("SELECT COUNT(*) AS n FROM listing_skips").get() as { n: number }).n).toBe(1);
    // Runs 2..: the clock is right again (2026-12-13), the upstream is healthy; hourly runs for 2 days.
    detailOk = true;
    vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
    for (let run = 0; run < 48; run++) {
      await collectSuperteam(env).catch(() => undefined);
      vi.setSystemTime(Date.now() + 3_600_000);
    }
    const stored = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'opportunity'").get() as { n: number }).n;
    expect(stored).toBe(1);
  });
});

describe("rk53 fix: a skip written with the right clock still holds for its period (control)", () => {
  it("a failed detail is not fetched again within 3 hours, and is fetched again after", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db } = makeD1();
    const env = { DB: db } as unknown as Env;
    let detailCalls = 0;
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify([{ slug: "late-one", status: "OPEN" }]));
      if (url.pathname.includes("/details/")) { detailCalls++; return new Response("{}", { status: 500 }); }
      return new Response("[]");
    });
    vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
    await collectSuperteam(env).catch(() => undefined);
    for (const h of [1, 2]) {
      vi.setSystemTime(new Date(Date.parse("2026-12-13T00:07:00Z") + h * 3_600_000));
      await collectSuperteam(env).catch(() => undefined);
    }
    expect(detailCalls).toBe(1);
    vi.setSystemTime(new Date(Date.parse("2026-12-13T00:07:00Z") + 3 * 3_600_000 + 1000));
    await collectSuperteam(env).catch(() => undefined);
    expect(detailCalls).toBe(2);
  });
});
