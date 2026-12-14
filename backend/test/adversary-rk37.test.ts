import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));
const row = (idx: number, over: Record<string, unknown>) => {
  const r = structuredClone(fixture.data[0]);
  r.id = r.id.replace("_20_", `_${idx}_`);
  Object.assign(r.attributes, over);
  return r;
};

// Adversary pass rk37. Base row: test/fixtures/cg_liquidity_events.docs_example.json (CoinGecko docs example); the
// extra rows are that row with another index and amount (constructed).
describe("adversary rk37 liquidity sum", () => {
  it("A: a transaction with a remove row whose amount is unreadable is not stored as the sum of the other rows", async () => {
    const rows = [row(20, { volume_in_usd: "30000" }), row(21, { volume_in_usd: null })];
    const ev = await parseLiquidity({ data: rows }, STARTER_TOKENS[0]!);
    expect(ev.map((e) => e.evidence.amountUsd)).not.toContain(30000);
  });
  it("B: rows summing past the double range do not store a non-finite amount", async () => {
    const rows = [row(20, { volume_in_usd: "1e308" }), row(21, { volume_in_usd: "1e308" })];
    const ev = await parseLiquidity({ data: rows }, STARTER_TOKENS[0]!);
    for (const e of ev) expect(Number.isFinite(e.evidence.amountUsd)).toBe(true);
  });
});
