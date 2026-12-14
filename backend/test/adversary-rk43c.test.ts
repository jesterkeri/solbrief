import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";
import { numberOrUndefined } from "../src/values";
import { ms as budget } from "./support/budget";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));

// Adversary pass rk43c. The input is the CoinGecko docs example row with one hostile amount string:
// a long run of digits that ends in a non-digit. A response may be up to 512 KB (src/coingecko.ts).
describe("adversary rk43c", () => {
  it("A: a long digit string that is not a number is refused in linear time, not quadratic", async () => {
    const hostile = "1".repeat(30_000) + "x";
    expect(numberOrUndefined(hostile)).toBeUndefined();
    const r = structuredClone(fixture.data[0]);
    r.attributes.kind = "remove";
    r.attributes.volume_in_usd = hostile;
    const t0 = performance.now();
    await parseLiquidity({ data: [r] }, STARTER_TOKENS[0]!);
    const ms = performance.now() - t0;
    // Linear parsing of 30 KB takes well under a millisecond; the backtracking regex takes about a second.
    expect(ms).toBeLessThan(budget(250));
  });
});

describe("rk43c fix: the number pattern has one way to match", () => {
  it("accepts exactly the strings the rk38 pattern accepted (200,000 random short strings)", async () => {
    const { numberOrUndefined } = await import("../src/values");
    const old = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
    const chars = ["0", "1", "9", ".", "e", "E", "+", "-", " ", "\t", "x", "_"];
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
    for (let i = 0; i < 200_000; i++) {
      let s = "";
      for (let j = rnd(9); j > 0; j--) s += chars[rnd(chars.length)];
      expect(numberOrUndefined(s) !== undefined, JSON.stringify(s)).toBe(old.test(s) && Number.isFinite(Number(s)));
    }
  });
  it("every hostile shape of 100,000 characters is refused in under 50 ms wall clock (200 ms on CI)", async () => {
    const { numberOrUndefined } = await import("../src/values");
    const n = 100_000, d = "1".repeat(n);
    for (const s of [`${d}x`, `.${d}x`, `${d}.${d}x`, `1e${d}x`, `${d}e${d}x`, `${" ".repeat(n)}x`, `1${" ".repeat(n)}x`, `+${d}.`.repeat(2)]) {
      const t = performance.now();
      expect(numberOrUndefined(s)).toBeUndefined();
      expect(performance.now() - t, s.slice(0, 12)).toBeLessThan(budget(50));
    }
  });
});
