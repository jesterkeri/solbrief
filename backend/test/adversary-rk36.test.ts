import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";

// Adversary pass rk36. Base row: test/fixtures/cg_liquidity_events.docs_example.json (CoinGecko docs example).
// Its row id ends "_20_<ts>": the 20 is the event's index inside the transaction, so one transaction can
// hold several remove events. The second row is the same row with index 21 and another amount (constructed).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));

describe("adversary rk36 liquidity", () => {
  it("two remove events in one transaction are not collapsed into one id that silently drops one amount", async () => {
    const a = fixture.data[0];
    const b = structuredClone(a);
    b.id = a.id.replace("_20_", "_21_");
    b.attributes.volume_in_usd = "90000.5";
    for (const rows of [[a, b], [b, a]]) {
      const events = await parseLiquidity({ data: rows }, STARTER_TOKENS[0]!);
      const ids = new Set(events.map((e) => e.id));
      expect(ids.size).toBe(events.length); // insert-or-ignore on a repeated id keeps whichever row came first
      const total = events.reduce((n, e) => n + (e.evidence.amountUsd ?? 0), 0);
      expect(total).toBeCloseTo(38593.231589 + 90000.5, 3); // no withdrawn amount is lost
    }
  });
});

describe("rk36 fix: one event per transaction", () => {
  it("three rows of one transaction give one event with the same amount in every order; a repeated row counts once", async () => {
    const a = fixture.data[0];
    const rows = [0.1, 0.2, 0.3].map((usd, i) => {
      const r = structuredClone(a);
      r.id = a.id.replace("_20_", `_2${i}_`);
      r.attributes.volume_in_usd = String(26000 + usd);
      return r;
    });
    const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const amounts = new Set<number>();
    for (const o of orders) {
      const events = await parseLiquidity({ data: [...o.map((i) => rows[i]), rows[o[0]!]] }, STARTER_TOKENS[0]!);
      expect(events).toHaveLength(1);
      amounts.add(events[0]!.evidence.amountUsd!);
    }
    expect(amounts.size).toBe(1);
    expect([...amounts][0]).toBeCloseTo(78000.6, 6);
  });
});
