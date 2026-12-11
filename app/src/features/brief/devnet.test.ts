import assert from 'node:assert/strict'
import { test } from 'node:test'

import { assertDevnetGenesis, DEVNET_GENESIS_HASH } from './devnet.ts'

// Mainnet-beta genesis hash, read from https://api.mainnet-beta.solana.com (getGenesisHash) on 2026-12-10.
const MAINNET_GENESIS_HASH = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'

test('accepts the devnet genesis hash', () => {
  assert.doesNotThrow(() => assertDevnetGenesis(DEVNET_GENESIS_HASH))
})

test('rejects mainnet and anything else, even when the cluster is labelled devnet', () => {
  for (const hash of [MAINNET_GENESIS_HASH, '', DEVNET_GENESIS_HASH.toLowerCase()]) {
    assert.throws(() => assertDevnetGenesis(hash), /not Solana devnet/)
  }
})

test('the devnet genesis hash is the real one (adversary r13: no test pinned the constant)', () => {
  // Read from https://api.devnet.solana.com (getGenesisHash).
  assert.equal(DEVNET_GENESIS_HASH, 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')
})
