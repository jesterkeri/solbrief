// Adversary round 3 (token checker). Real saved CoinGecko answers (jup-token.json, jup-info.json), changed only where
// each test says so. Run: cd app && node --test src/features/token/data/adversary-r3-impossible.test.ts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { checks, parseInfo, parseMarket, verdict } from './token-report.ts'

const load = (name: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const NOW = Date.parse('2026-12-18T22:30:00Z')

// Every check clean in the real JUP answers, so one change decides the verdict.
function cleanInfo(): any {
  const body = load('jup-info.json')
  body.data.attributes.is_honeypot = 'no'
  body.data.attributes.holders.distribution_percentage.top_10 = '20'
  // Fixture: the other buckets still add up to the whole supply (adversary r13 checks they do).
  body.data.attributes.holders.distribution_percentage.rest = String(
    100 -
      Number(body.data.attributes.holders.distribution_percentage.top_10) -
      Number(body.data.attributes.holders.distribution_percentage['11_20']) -
      Number(body.data.attributes.holders.distribution_percentage['21_40']),
  )
  return body
}
const good = { detail: 'x', title: 'No bigger token with this name', tone: 'good' } as const

test('control: the real JUP answers with every safety check clean give "No warning signs found"', () => {
  const cs = checks(parseMarket(load('jup-token.json'), JUP), parseInfo(cleanInfo(), JUP), NOW, good)
  assert.equal(verdict(cs).tone, 'clear')
})

test('a pool dated before Solana existed (epoch zero) is not read as "has some history"', () => {
  const token = load('jup-token.json')
  for (const p of token.included) if (p.type === 'pool') p.attributes.pool_created_at = '1970-01-01T00:00:00Z'
  const cs = checks(parseMarket(token, JUP), parseInfo(cleanInfo(), JUP), NOW, good)
  const age = cs.find((c) => /history|very new|pool age/i.test(c.title))!
  assert.notEqual(age.tone, 'good', `${age.title}: ${age.detail}`)
  assert.notEqual(verdict(cs).tone, 'clear', 'a token with an impossible pool date gets "No warning signs found"')
})

test('a launchpad block that cannot be read is not a silent pass', () => {
  const body = cleanInfo()
  body.data.attributes.launchpad_details = { graduation_percentage: 41.2, completed: null }
  const info = parseInfo(body, JUP)
  const cs = checks(parseMarket(load('jup-token.json'), JUP), info, NOW, good)
  const row = cs.find((c) => /launchpad/i.test(c.title + c.detail))
  assert.ok(row && row.tone !== 'good', 'launchpad state is unknown but nothing says so')
  assert.notEqual(verdict(cs).tone, 'clear', 'verdict says "No warning signs found" with the launchpad state unknown')
})
