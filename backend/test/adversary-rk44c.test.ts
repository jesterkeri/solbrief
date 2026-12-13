import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";

// Adversary pass rk44c. Spec (brief, "Stated rule (withdrawals)" and the goal "a crash on collector-shaped
// input"): one withdrawal event per (pool, transaction) from the rows of the response; a row that cannot be
// read makes only its own transaction unusable. Rows: test/fixtures/cg_liquidity_events.docs_example.json.
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));

describe("rk44c one row with deeply nested extra attributes", () => {
  it("does not stop the other transactions of the response from being stored", async () => {
    const good = fixture.data[0];
    const bad = structuredClone(good);
    delete bad.id; // a row without a string id is identified by its attributes (canonical)
    // Changed (disclosed): the fixture has one row, so the fallback gave the bad row the good row's own
    // transaction, which the stated rule makes unusable; the bad row now has its own transaction. Assertion unchanged.
    bad.attributes.tx_hash = good.attributes.tx_hash.slice(0, -1) + (good.attributes.tx_hash.endsWith("2") ? "3" : "2");
    // 512 KB cap of cgGet: nesting of this depth fits well inside it.
    const depth = 100_000;
    bad.attributes.extra = "NESTED";
    const text = `{"data":[${JSON.stringify(good)},${JSON.stringify(bad).replace('"NESTED"', "[".repeat(depth) + "]".repeat(depth))}]}`;
    const json = JSON.parse(text);
    const out = await parseLiquidity(json, STARTER_TOKENS[0]!);
    expect(out.map((e) => e.evidence.txSignature)).toContain(good.attributes.tx_hash);
  });
});

describe("rk44c fix: a row too deep to identify makes only its own transaction unknown", () => {
  const deep = (n: number) => { let v: unknown = 1; for (let i = 0; i < n; i++) v = [v]; return v; };
  const nestedObj = (n: number, order: "ab" | "ba") => { let v: unknown = 1; for (let i = 0; i < n; i++) v = order === "ab" ? { a: v, b: i } : { b: i, a: v }; return v; };
  it("the deep row's transaction is not stored; another transaction in the same response is", async () => {
    const good = fixture.data[0];
    const other = structuredClone(good);
    delete other.id;
    other.attributes.tx_hash = good.attributes.tx_hash.slice(0, -1) + (good.attributes.tx_hash.endsWith("2") ? "3" : "2");
    other.attributes.extra = deep(5000);
    const ev = await parseLiquidity({ data: [good, other] }, STARTER_TOKENS[0]!);
    expect(ev.map((e) => e.evidence.txSignature)).toEqual([good.attributes.tx_hash]);
  });
  it("an id-less row 30 levels deep is still identified: a copy with its keys in another order counts once", async () => {
    const a = structuredClone(fixture.data[0]);
    delete a.id;
    a.attributes.extra = nestedObj(30, "ab");
    const b = structuredClone(a);
    b.attributes.extra = nestedObj(30, "ba");
    const one = await parseLiquidity({ data: [a] }, STARTER_TOKENS[0]!);
    const both = await parseLiquidity({ data: [a, b] }, STARTER_TOKENS[0]!);
    expect(one).toHaveLength(1);
    expect(both.map((e) => e.evidence.amountUsd)).toEqual(one.map((e) => e.evidence.amountUsd));
  });
});
