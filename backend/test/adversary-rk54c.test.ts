import { afterEach, describe, expect, it, vi } from "vitest";
import { collectSuperteam } from "../src/collectors/superteam";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

// Adversary pass rk54c. Spec (brief, rk48c, rk53): "Details go first to listings never tried, then to ones
// tried before, oldest retry time first", and a skip whose retry time is further ahead than its reason
// allows "is due now"; "every listing within those bounds is stored over later runs". Standing goal: a
// clock that differs between runs, upstream calls that keep failing. One run with a clock a year ahead left
// a "failed" skip on a healthy listing; the real clock then runs hourly while 120 other listings keep
// failing. The wrongly-stamped listing is due, but it sorts after every listing stamped by the right
// clock, so it never gets a detail slot. Payloads are constructed with the shapes the collector reads.
describe("rk54c a skip stamped by a wrong clock is due now, and must not queue behind every honest retry", () => {
  it("120 persistently failing listings: the healthy listing whose skip was stamped a year ahead is stored within 72 hourly runs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { db, raw } = makeD1();
    const env = { DB: db } as unknown as Env;
    const items = [{ slug: "healthy-x", status: "OPEN" }, ...Array.from({ length: 120 }, (_, i) => ({ slug: `bad-${i}`, status: "OPEN" }))];
    let xOk = false;
    vi.stubGlobal("fetch", async (u: string) => {
      const url = new URL(u);
      if (url.pathname === "/api/hackathon") return new Response(JSON.stringify(items));
      if (url.pathname.includes("/details/")) {
        const slug = url.pathname.split("/").pop()!;
        if (slug === "healthy-x" && xOk) return new Response(JSON.stringify({ slug, status: "OPEN", type: "hackathon", title: "Healthy X", skills: [{ skills: "Rust" }] }));
        return new Response("{}", { status: 500 });
      }
      return new Response("[]");
    });
    // The skip a run with a clock one year ahead left on the healthy listing.
    raw.prepare("INSERT INTO listing_skips (slug, reason, retry_after) VALUES (?1,?2,?3)").run("healthy-x", "failed", "2027-12-13T03:00:00.000Z");
    xOk = true;
    vi.setSystemTime(new Date("2026-12-13T00:07:00Z"));
    for (let run = 0; run < 72; run++) {
      await collectSuperteam(env).catch(() => undefined);
      vi.setSystemTime(Date.now() + 3_600_000);
    }
    const stored = (raw.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'opportunity'").get() as { n: number }).n;
    expect(stored).toBe(1);
  });
});
