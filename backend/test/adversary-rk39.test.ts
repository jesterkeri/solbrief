import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseLiquidity } from "../src/collectors/liquidity";
import { STARTER_TOKENS } from "../src/config";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/cg_liquidity_events.docs_example.json", import.meta.url), "utf8"));
const withHash = (tx_hash: string) => {
  const r = structuredClone(fixture.data[0]);
  r.attributes.tx_hash = tx_hash;
  r.attributes.volume_in_usd = "30000";
  return r;
};

// Adversary pass rk39. Base row: the CoinGecko docs example fixture; only tx_hash changed (constructed).
// Contract: src/values.ts, "Solana transaction signatures are base58, 64 bytes (87 or 88 chars). Anything else
// is rejected." A 64-byte signature never encodes to 64 characters, so such a hash is not a signature.
describe("adversary rk39 transaction signature length", () => {
  it("control: the docs example signature (real length) is stored", async () => {
    const real = fixture.data[0].attributes.tx_hash as string;
    const ev = await parseLiquidity({ data: [withHash(real)] }, STARTER_TOKENS[0]!);
    expect(ev).toHaveLength(1);
  });
  // Changed (disclosed, Codex ranker r7 F4): the input was "1" x 64, which is 64 zero bytes, a valid
  // structural encoding. "2" x 64 decodes to 47 bytes, so it cannot be a signature. Assertion unchanged.
  it("a 64-character tx_hash that does not decode to 64 bytes is not stored as a transaction signature", async () => {
    const ev = await parseLiquidity({ data: [withHash("2".repeat(64))] }, STARTER_TOKENS[0]!);
    expect(ev).toHaveLength(0);
  });
  it("a 90-character tx_hash is not stored as a transaction signature", async () => {
    const ev = await parseLiquidity({ data: [withHash("z".repeat(90))] }, STARTER_TOKENS[0]!);
    expect(ev).toHaveLength(0);
  });
});

describe("rk39 fix: a signature decodes to exactly 64 bytes", () => {
  it("accepts real-length encodings of 64 bytes and refuses other byte counts at the same lengths", async () => {
    const { isSolanaSignature } = await import("../src/values");
    const enc = (bytes: Uint8Array) => {
      const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
      let z = 0;
      while (z < bytes.length && bytes[z] === 0) z++;
      let n = 0n;
      for (const b of bytes) n = n * 256n + BigInt(b);
      let out = "";
      while (n > 0n) { out = A[Number(n % 58n)] + out; n /= 58n; }
      return "1".repeat(z) + out;
    };
    for (let seed = 1; seed <= 200; seed++) {
      const b = new Uint8Array(64).map((_, i) => (seed * 131 + i * 7919) % 256);
      if (seed % 50 === 0) b[0] = 0;
      expect(isSolanaSignature(enc(b)), enc(b)).toBe(true);
      const short = enc(b.slice(1)); // 63 bytes
      expect(isSolanaSignature(short), short).toBe(false);
    }
    expect(isSolanaSignature(enc(new Uint8Array(65).fill(255)))).toBe(false);
  });
});
