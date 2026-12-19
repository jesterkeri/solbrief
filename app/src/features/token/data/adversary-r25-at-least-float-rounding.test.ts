// Adversary round 25 (token checker). Spec: "never a made-up, rounded-away, impossible or wrongly labelled number".
// The look-alike warning prints the bigger token's liquidity as "at least $X" (usdAtLeast), rounded down so it never
// claims more than it has (round 15). It rounds down in floating point: 1.13 * 100 is 112.99999999999999, so exactly
// $1,130,000 is printed "at least $1.12M", a step below what CoinGecko reports, and the same for 198 round values a
// million, a billion or a trillion in size. A figure exactly on the printed grid must print as itself.
// No saved answer is changed: the number is a plain argument.
// Run: cd app && node --test src/features/token/data/adversary-r25-at-least-float-rounding.test.ts
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { usdAtLeast } from './token-report.ts'

test('exactly $1.13M, $1.13B and $1.13T are printed as themselves', () => {
  assert.equal(usdAtLeast(1_130_000), '$1.13M')
  assert.equal(usdAtLeast(1_130_000_000), '$1.13B')
  assert.equal(usdAtLeast(1_130_000_000_000), '$1.13T')
})

test('every value on the two-decimal grid from 1.00 to 9.99 of a million prints as itself', () => {
  const wrong: string[] = []
  for (let i = 100; i < 1000; i++) {
    const n = i * 10_000
    const want = `$${(i / 100).toFixed(2)}M`
    if (usdAtLeast(n) !== want) wrong.push(`${n} -> ${usdAtLeast(n)} (want ${want})`)
  }
  assert.deepEqual(wrong, [])
})
