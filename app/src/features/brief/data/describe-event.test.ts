import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { BriefEvent } from './brief-types.ts'
import { describeEvent, observedLabel, pct, price, timeLeft, usd } from './describe-event.ts'

const now = new Date('2026-12-11T14:05:00.000Z')
const base = { observedAt: '2026-12-11T14:02:00.000Z', subject: {} }

test('money, prices and moves', () => {
  assert.equal(usd(1_200_000), '$1.2M')
  assert.equal(usd(15_000), '$15K')
  assert.equal(usd(1500), '$1,500')
  assert.equal(price(0.9234), '$0.92')
  assert.equal(price(0.0000213), '$0.000021')
  assert.equal(pct(18), '+18%')
  assert.equal(pct(-9.44), '−9.4%')
  assert.equal(observedLabel('2026-12-11T14:02:00.000Z'), '14:02 UTC, 11 Dec')
  assert.equal(observedLabel('nope'), '')
})

test('time left', () => {
  assert.equal(timeLeft('2026-12-12T10:00:00.000Z', now), '19 hours left')
  assert.equal(timeLeft('2026-12-17T14:05:00.000Z', now), '6 days left')
  assert.equal(timeLeft('2026-12-11T14:00:00.000Z', now), 'Closed')
  assert.equal(timeLeft('x', now), undefined)
})

test('a liquidity withdrawal links its transaction on Solscan', () => {
  const v = describeEvent(
    {
      ...base,
      evidence: { amountUsd: 1_200_000, source: 'coingecko', txSignature: '5h3Kabcdefghijk9wQp' },
      id: 'a',
      subject: { token: 'JUP' },
      type: 'liquidity_withdrawal',
    } as BriefEvent,
    now,
  )
  assert.equal(v.title, '$1.2M pulled from a JUP pool')
  assert.equal(v.proof?.url, 'https://solscan.io/tx/5h3Kabcdefghijk9wQp')
  assert.equal(v.source, 'Data by CoinGecko API')
  assert.ok(v.market)
})

test('a price move, an SDK major and a listing', () => {
  assert.equal(
    describeEvent(
      {
        ...base,
        evidence: { pctMove: -9, source: 'coingecko' },
        id: 'b',
        subject: { token: 'SOL' },
        type: 'price_move',
      } as BriefEvent,
      now,
    ).title,
    'SOL is down 9%',
  )
  const sdk = describeEvent(
    {
      ...base,
      evidence: { major: 3, source: 'npm', version: '3.0.0' },
      id: 'c',
      subject: { pkg: '@solana/kit' },
      type: 'sdk_major',
    } as BriefEvent,
    now,
  )
  assert.equal(sdk.title, 'Solana Kit 3.0 is out')
  assert.equal(sdk.market, false)
  const op = describeEvent(
    {
      ...base,
      deadline: '2026-12-17T14:05:00.000Z',
      evidence: {
        listingType: 'bounty',
        rewardAmount: 1500,
        rewardToken: 'USDC',
        source: 'superteam',
        title: ' Video ',
        url: 'https://superteam.fun/earn/listing/x',
      },
      id: 'd',
      requirements: { region: ['Nigeria'], skills: ['Video'] },
      type: 'opportunity',
    } as BriefEvent,
    now,
  )
  assert.deepEqual(op.chips, ['1,500 USDC', '6 days left', 'Open to Nigeria'])
  assert.equal(op.title, 'Video')
  assert.equal(op.kind, 'Bounty')
  assert.equal(op.link?.label, 'Open on Superteam Earn')
})

test('missing fields never print undefined or NaN', () => {
  for (const type of ['price_move', 'liquidity_withdrawal', 'opportunity', 'sdk_major'] as const) {
    const v = describeEvent({ ...base, evidence: { source: 'web' }, id: 'e', type } as BriefEvent, now)
    const text = JSON.stringify(v)
    assert.ok(!/undefined|NaN/.test(text), text)
  }
})
