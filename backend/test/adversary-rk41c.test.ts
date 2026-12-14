import { describe, expect, it } from "vitest";
import { isoOrUndefined } from "../src/values";

// Adversary pass rk41c. Contract: values.ts, a date string is stored only if it is a whole ISO date or
// date-time with an optional Z or offset; a date-only string is read as UTC.
describe("adversary rk41c date parsing", () => {
  it("a date-time written without a zone is read the same way whatever zone the process runs in (as UTC, like a date-only string)", () => {
    expect(isoOrUndefined("2026-12-31", "deadline")).toBe("2026-12-31T00:00:00.000Z");
    expect(isoOrUndefined("2026-12-31T10:00", "deadline")).toBe("2026-12-31T10:00:00.000Z");
    expect(isoOrUndefined("2026-12-31 10:00:00", "deadline")).toBe("2026-12-31T10:00:00.000Z");
  });
});

describe("rk41c fix: the same result in every host time zone", () => {
  it("zone-less date-times, a space separator, offsets and Z give the same instant whatever TZ the process runs in", async () => {
    const { execFileSync } = await import("node:child_process");
    const script = `import("./src/values.ts").then(({isoOrUndefined:f})=>console.log(JSON.stringify(["2026-12-31T10:00","2026-12-31 10:00:00","2026-12-31T10:00:00.5","2026-12-31T10:00:00+02:00","2026-12-31T10:00:00Z","2026-12-31"].map(v=>f(v,"deadline",Date.parse("2026-06-01T00:00:00Z"))))))`;
    const run = (tz: string) => execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "-e", script], { cwd: process.cwd(), env: { ...process.env, TZ: tz }, encoding: "utf8" }).trim();
    const utc = run("UTC");
    expect(JSON.parse(utc)).toEqual(["2026-12-31T10:00:00.000Z", "2026-12-31T10:00:00.000Z", "2026-12-31T10:00:00.500Z", "2026-12-31T08:00:00.000Z", "2026-12-31T10:00:00.000Z", "2026-12-31T00:00:00.000Z"]);
    for (const tz of ["Africa/Lagos", "America/New_York", "Asia/Kolkata", "Pacific/Kiritimati"]) expect(run(tz), tz).toBe(utc);
  });
});
