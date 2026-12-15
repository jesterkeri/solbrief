import assert from 'node:assert/strict'
import { test } from 'node:test'

import { briefQuery, EMPTY_PROFILE, parseProfile, STARTER_TOKENS } from './profile.ts'

test('only the groups the user ticked are sent', () => {
  const p = {
    ...EMPTY_PROFILE,
    packages: { '@solana/kit': 2 },
    region: 'Nigeria',
    skills: ['Video', 'Writing'],
    tokens: ['JUP'],
  }
  assert.equal(briefQuery(p), '')
  assert.equal(briefQuery({ ...p, watch: { dev: false, market: true, work: false } }), 'token=JUP')
  assert.equal(
    briefQuery({ ...p, watch: { dev: true, market: false, work: true } }),
    'skill=Video&skill=Writing&skill=Content&region=Nigeria&pkg=%40solana%2Fkit%3A2',
  )
  assert.equal(
    briefQuery({ ...p, region: 'Other', watch: { dev: false, market: false, work: true } }),
    'skill=Video&skill=Writing&skill=Content',
  )
})

test('a stored profile is read field by field', () => {
  assert.deepEqual(parseProfile(null), EMPTY_PROFILE)
  const p = parseProfile({
    done: true,
    name: 'Ada',
    packages: { '@solana/kit': 2, 'left-pad': 1, '@solana/web3.js': 1.5 },
    region: 'Mars',
    skills: ['Video', 'Hacking'],
    tokens: ['JUP', 'DOGE', 'SOL', 'BONK', 'JUP'],
    watch: { market: true },
  })
  assert.equal(p.done, true)
  assert.deepEqual(p.packages, { '@solana/kit': 2 })
  assert.equal(p.region, '')
  assert.deepEqual(p.skills, ['Video'])
  assert.deepEqual(p.tokens, ['JUP', 'SOL', 'BONK'])
  assert.deepEqual(p.watch, { dev: false, market: true, work: false })
})

test('the token list is the one the backend collects prices and withdrawals for', async () => {
  const config = await import(new URL('../../../../../backend/src/config.ts', import.meta.url).href)
  const ids = (xs: readonly { coingeckoId: string; symbol: string }[]) =>
    xs.map((t) => `${t.symbol} ${t.coingeckoId}`).sort()
  assert.deepEqual(ids(STARTER_TOKENS), ids(config.PRICE_TOKENS))
  assert.deepEqual(ids(STARTER_TOKENS.filter((t) => t.pool)), ids(config.STARTER_TOKENS))
})
