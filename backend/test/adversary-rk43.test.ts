import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";
import { eventId } from "../src/id";
import { insertEvents } from "../src/store";
import type { Env } from "../src/types";
import { makeD1 } from "./support/d1";

// Adversary pass rk43. Real-world condition: state left in the database by an earlier version. Before
// a776be2 (rk36) the liquidity collector stored one event per remove ROW under the (pool, tx) id, so a
// transaction with several remove rows was stored with the first row's amount only (git show
// a776be2^:backend/src/collectors/liquidity.ts). Spec (brief, "Stated rule (withdrawals)"): one event per
// (pool, transaction); its amount is the sum of that transaction's remove rows in the response.
// Rows: test/fixtures/cg_liquidity_events.docs_example.json (CoinGecko docs example); the second row is the
// first with row index 21 and another amount (constructed, as in adversary-rk36).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));

describe("rk43 a withdrawal stored by the previous build with one row's amount", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is stored with the transaction's total once the new build sees all its rows", async () => {
    const tok = STARTER_TOKENS[0]!;
    const a = fixture.data[0];
    const b = structuredClone(a);
    b.id = a.id.replace("_20_", "_21_");
    b.attributes.volume_in_usd = "90000.5";
    const { db, raw } = makeD1();
    const env = { DB: db, COINGECKO_API_KEY: "test-sentinel" } as Env;
    // What the previous build left behind: the (pool, tx) id with the first row's amount only.
    await insertEvents(env, [{
      id: await eventId("lw", tok.pool, a.attributes.tx_hash), type: "liquidity_withdrawal", observedAt: new Date(a.attributes.block_timestamp).toISOString(),
      subject: { token: tok.symbol, pool: tok.pool }, evidence: { source: "coingecko", txSignature: a.attributes.tx_hash, amountUsd: Number(a.attributes.volume_in_usd) },
    }]);
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(u.includes(tok.pool) ? { data: [a, b] } : { data: [] })));
    await collectLiquidity(env);
    const rows = raw.prepare("SELECT evidence FROM events WHERE type = 'liquidity_withdrawal'").all() as { evidence: string }[];
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!.evidence).amountUsd).toBeCloseTo(38593.231589 + 90000.5, 3);
  });
});

describe("rk43 fix: a stored withdrawal amount only rises toward the transaction's total", () => {
  afterEach(() => vi.unstubAllGlobals());
  const tok = STARTER_TOKENS[0]!;
  const rowsOf = () => {
    const a = fixture.data[0];
    const b = structuredClone(a);
    b.id = a.id.replace("_20_", "_21_");
    b.attributes.volume_in_usd = "90000.5";
    return { a, b };
  };
  const run = async (env: Env, data: unknown[]) => {
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(u.includes(tok.pool) ? { data } : { data: [] })));
    await collectLiquidity(env);
  };
  const amounts = (raw: ReturnType<typeof makeD1>["raw"]) =>
    (raw.prepare("SELECT evidence FROM events WHERE type = 'liquidity_withdrawal'").all() as { evidence: string }[]).map((r) => JSON.parse(r.evidence).amountUsd);
  it("one run sees one row, a later run all rows: the total; a run after that sees one row again: still the total", async () => {
    const { a, b } = rowsOf();
    const { db, raw } = makeD1();
    const env = { DB: db, COINGECKO_API_KEY: "test-sentinel" } as Env;
    await run(env, [b]);
    expect(amounts(raw)).toEqual([90000.5]);
    await run(env, [a, b]);
    expect(amounts(raw)[0]).toBeCloseTo(128593.731589, 3);
    await run(env, [a]);
    expect(amounts(raw)[0]).toBeCloseTo(128593.731589, 3);
  });
  it("a stored amount that is not a number is left alone", async () => {
    const { a, b } = rowsOf();
    const { db, raw } = makeD1();
    const env = { DB: db, COINGECKO_API_KEY: "test-sentinel" } as Env;
    await run(env, [a]);
    raw.prepare("UPDATE events SET evidence = json_set(evidence, '$.amountUsd', 'lots')").run();
    await run(env, [a, b]);
    expect(amounts(raw)).toEqual(["lots"]);
  });
});
