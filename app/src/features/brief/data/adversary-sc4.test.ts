// Adversary sc4 against feat/app-screens 01326cf (node --test).
import assert from 'node:assert/strict'
import test from 'node:test'

import { describeEvent, price, usd } from './describe-event.ts'

const NOW = new Date('2026-12-11T14:05:00Z')

// Spec: "A Solscan proof shows only for a real txSignature." Any non-empty string is turned into a link.
test('a txSignature that is not a Solana signature gets no Solscan proof', () => {
  for (const sig of ['abc/../../address/x', 'a b', 'x?y=1#z', 'https://evil.example/']) {
    const v = describeEvent(
      {
        evidence: { amountUsd: 30_000, source: 'coingecko', txSignature: sig },
        id: 'lw_1',
        observedAt: '2026-12-11T14:02:00.000Z',
        subject: { pool: 'P', token: 'JUP' },
        type: 'liquidity_withdrawal',
      } as never,
      NOW,
    )
    assert.equal(v.proof, undefined, `proof for "${sig}" was ${v.proof?.url}`)
  }
})

// Spec: "a band starts where rounding reaches it" and "never ... 1000K".
test('usd just under the K/M band edge never reads 1000K', () => {
  assert.doesNotMatch(usd(999_949.9999999999), /1000K/)
})

// Spec: numbers well formed; price(1000) is "$1,000" but a price that rounds up to 1000 loses the separator.
test('a price that rounds to 1000 is written like $1,000', () => {
  assert.doesNotMatch(price(999.996), /^\$\d{4}/)
})
