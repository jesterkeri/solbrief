import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { sendPushes } from "../src/push";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary alerts r5, spec 7 ("At most 100 phones ... What strangers send cannot grow storage without bound") and the
// win condition "a stranger hurts others". A token is only a string in a fixed format: nothing proves a caller owns it,
// and a registration is removed only by DELETE or by Expo saying DeviceNotRegistered, which Expo says only when a push is
// sent to it. A phone whose profile matches no event is never sent to, so it is never found out and holds its slot for ever.
const NOW = new Date("2026-12-14T12:00:00.000Z");
const empty = { followedTokens: [], followedPools: [], holdings: {}, skills: [], declaredPackages: {} };
const tok = (i: number) => `ExponentPushToken[${String(i).padStart(12, "x")}]`;
const call = (env: Env, method: string, token: string, change?: number) =>
  worker.fetch(new Request("https://x/devices", { method, body: JSON.stringify(method === "POST" ? { token, profile: empty } : { token }),
    headers: { "content-type": "application/json", ...(change === undefined ? {} : { "x-change": String(change) }) } }), env);

describe("strangers", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => vi.useRealTimers());

  it("100 registrations nobody has renewed for 90 days (the app renews on every open) do not keep a real phone out", async () => {
    const { db } = makeD1();
    const env = { DB: db } as Env;
    for (let i = 0; i < 100; i++) expect((await call(env, "POST", tok(i))).status).toBe(200);
    // Three months of push runs: nothing to send, so no phone is ever found to be gone.
    for (let d = 1; d <= 90; d += 30) { vi.setSystemTime(NOW.getTime() + d * 86_400_000); await sendPushes(env, () => new Date()); }
    vi.setSystemTime(NOW.getTime() + 90 * 86_400_000);
    const real = await call(env, "POST", "ExponentPushToken[realphone0001]");
    expect(real.status).toBe(200); // fails: 503 full
  });

  it("the numbers kept for phones that are not registered stay bounded however many strangers ask", async () => {
    const { db, raw } = makeD1();
    const env = { DB: db } as Env;
    for (let i = 0; i < 1000; i++) await call(env, "DELETE", tok(i), 1);
    const n = (raw.prepare("SELECT COUNT(*) AS n FROM device_changes").get() as { n: number }).n;
    expect(n).toBeLessThan(1000); // fails: one row for every stranger, kept 30 days
  });
});
