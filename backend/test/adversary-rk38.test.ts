import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { toEvent } from "../src/collectors/superteam";
import { STARTER_TOKENS } from "../src/config";
import { isoOrUndefined, numberOrUndefined } from "../src/values";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));
const row = (id: string, over: Record<string, unknown>) => {
  const r = structuredClone(fixture.data[0]);
  r.id = id;
  Object.assign(r.attributes, over);
  return r;
};
const day = 86400_000;

// Adversary pass rk38. Inputs are constructed (a real date prefix with trailing text; the CoinGecko docs
// example row with other ids and amounts).
describe("adversary rk38", () => {
  it("A: a deadline string whose text after the date is not a time never moves the stored date", async () => {
    const ahead = new Date(Date.now() + 30 * day).toISOString().slice(0, 10);
    const e = await toEvent({ slug: "x", title: "t", deadline: `${ahead} junk` }, "x");
    // Either unreadable (no deadline) or still the date the source wrote (a day of timezone slack).
    if (e.deadline !== undefined) {
      const diff = Math.abs(Date.parse(e.deadline) - Date.parse(`${ahead}T00:00:00Z`));
      expect(diff).toBeLessThanOrEqual(day);
    }
    expect(isoOrUndefined(`${ahead} junk`, "deadline") === undefined
      || Math.abs(Date.parse(isoOrUndefined(`${ahead} junk`, "deadline")!) - Date.parse(`${ahead}T00:00:00Z`)) <= day).toBe(true);
  });

  it("B: the amount of a transaction does not depend on the order of two rows that share a row id", async () => {
    const a = row("same_id", { volume_in_usd: "30000" });
    const b = row("same_id", { volume_in_usd: "90000" });
    const one = await parseLiquidity({ data: [a, b] }, STARTER_TOKENS[0]!);
    const two = await parseLiquidity({ data: [b, a] }, STARTER_TOKENS[0]!);
    expect(one.map((e) => e.evidence.amountUsd)).toEqual(two.map((e) => e.evidence.amountUsd));
  });

  it("C: an amount written in hexadecimal is not read as that number", () => {
    expect(numberOrUndefined("0x1F4")).toBeUndefined();
  });
});

describe("rk38 fix: strict dates and decimals keep every real form", () => {
  it("accepts the date and number forms the sources send, and refuses trailing text", async () => {
    const { isoOrUndefined, numberOrUndefined } = await import("../src/values");
    for (const v of ["2026-01-15", "2026-01-15T10:00:00Z", "2026-01-15T10:00:00.000Z", "2026-01-15T10:00:00.123456Z", "2026-01-15T10:00:00+00:00", "2026-01-15T10:00Z", " 2026-01-15T10:00:00Z "])
      expect(isoOrUndefined(v), v).toBeDefined();
    for (const v of ["2026-01-15 junk", "2026-01-15T10:00:00Z (hi)", "2026-01-15 12:00 PM", "2026-01-15T10:00:00ZZ"])
      expect(isoOrUndefined(v), v).toBeUndefined();
    for (const [v, n] of [["38593.231589", 38593.231589], ["-3.5", -3.5], ["1e6", 1e6], [" 12 ", 12], [".5", 0.5]] as const)
      expect(numberOrUndefined(v), v).toBe(n);
    for (const v of ["0x1F4", "0b11", "0o7", "Infinity", "", " ", "1,000", "12abc"])
      expect(numberOrUndefined(v), v).toBeUndefined();
  });
});
