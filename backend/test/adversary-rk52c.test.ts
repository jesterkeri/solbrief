import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";

// Adversary pass rk52c. Spec (brief): hostile but collector-shaped input (any JSON within the response cap)
// must cost at most its own item, never "a CPU stall (about 10 ms of CPU per hostile page)". Stated rule
// (r7): "A liquidity row without a string id is identified by its attributes in sorted key order."
// Payload: the CoinGecko docs-example row (fixtures/cg_liquidity_events.docs_example.json) with its id removed
// and 35,000 extra attributes (about 330 KB, inside the collector's 512 KB cap). Measured here: the same row
// with a string id parses in about 2 ms, the id-less one in about 20 ms. The test is deterministic: it counts
// the elements handed to Array.prototype.sort (the identification sorts every attribute key), not wall time.
const fx = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));
const origSort = Array.prototype.sort;
afterEach(() => { Array.prototype.sort = origSort; });

describe("rk52c an id-less liquidity row with a wide attributes object costs bounded CPU", () => {
  it("identifying one id-less row with 35,000 attributes does not sort 35,000 keys", async () => {
    const row = structuredClone(fx.data[0]);
    delete row.id;
    const attrs: Record<string, unknown> = row.attributes;
    for (let i = 0; i < 35000; i++) { const k = i.toString(36); if (!(k in attrs)) attrs[k] = 0; }
    const text = JSON.stringify({ data: [row] });
    expect(text.length).toBeLessThan(512 * 1024);
    const json = JSON.parse(text);
    let sorted = 0;
    Array.prototype.sort = function (this: unknown[], cmp?: (a: never, b: never) => number) { sorted += this.length; return origSort.call(this, cmp as never); } as never;
    await parseLiquidity(json, STARTER_TOKENS[0]!);
    Array.prototype.sort = origSort;
    expect(sorted).toBeLessThan(5000);
  });
});

describe("rk52c fix: a row too wide to identify makes only its own transaction unknown (control)", () => {
  it("a normal id-less row in the same response is still stored; the wide row's transaction is not", async () => {
    const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const normal = structuredClone(fx.data[0]);
    delete normal.id;
    const wide = structuredClone(fx.data[0]);
    delete wide.id;
    wide.attributes.tx_hash = normal.attributes.tx_hash.slice(0, -1) + (normal.attributes.tx_hash.endsWith(A[1]!) ? A[2] : A[1]);
    for (let i = 0; i < 600; i++) wide.attributes[`extra${i}`] = 0;
    const ev = await parseLiquidity({ data: [normal, wide] }, STARTER_TOKENS[0]!);
    expect(ev.map((e) => e.evidence.txSignature)).toEqual([normal.attributes.tx_hash]);
  });
});
