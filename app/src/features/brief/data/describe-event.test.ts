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
  assert.equal(timeLeft('2026-12-12T10:00:00.000Z', now), '20 hours left')
  assert.equal(timeLeft('2026-12-17T14:05:00.000Z', now), '6 days left')
  assert.equal(timeLeft('2026-12-11T14:00:00.000Z', now), 'Closed')
  assert.equal(timeLeft('x', now), undefined)
})

test('a liquidity withdrawal links its transaction on Solscan', () => {
  const v = describeEvent(
    {
      ...base,
      evidence: { amountUsd: 1_200_000, source: 'coingecko', txSignature: '5h3K' + 'a'.repeat(80) + '9wQp' },
      id: 'a',
      subject: { token: 'JUP' },
      type: 'liquidity_withdrawal',
    } as BriefEvent,
    now,
  )
  assert.equal(v.title, '$1.2M pulled from a JUP pool')
  assert.equal(v.proof?.url, `https://solscan.io/tx/5h3K${'a'.repeat(80)}9wQp`)
  assert.equal(v.source, 'Powered by CoinGecko API')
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
  assert.deepEqual(op.chips, ['1,500 USDC', '6 days left', 'Region: Nigeria'])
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

test('sc1 fixes: amounts keep fractions, bands round up, tiny prices are written out', async () => {
  const { amount } = await import('./describe-event.ts')
  assert.equal(amount(0.5), '0.5')
  assert.equal(amount(2500.25), '2,500.25')
  assert.equal(usd(999_960), '$1M')
  assert.equal(price(2.1e-7), '$0.00000021')
  assert.equal(price(0), '$0')
  assert.equal(price(0.996), '$1.00')
  assert.equal(price(1e-25), 'under $0.000000000001')
  assert.equal(usd(1e30), 'over $999T')
  assert.equal(usd(0.42), '$0.42')
  assert.equal(amount(0.00004), '0.00004')
  assert.equal(amount(1e21), 'over 999T')
})

test('sc1 fixes: a hostile body is cleaned field by field, never crashing a card', async () => {
  const { parseBrief } = await import('./brief-types.ts')
  const b = parseBrief({
    items: [
      {
        event: {
          evidence: { rewardAmount: 'x', source: 'evil', title: 5, url: 'javascript:alert(1)' },
          id: 'o',
          observedAt: '2026-12-11T14:02:00.000Z',
          requirements: { region: 'Nigeria', skills: 'Video' },
          subject: { token: 7 },
          type: 'opportunity',
        },
        push: true,
        reasons: ['r', 3],
      },
    ],
    now: '2026-12-11T14:05:00.000Z',
    push: 'o',
  })
  const v = describeEvent(b.items[0]!.event, now)
  assert.equal(v.title, 'Untitled listing')
  assert.equal(v.link, undefined)
  assert.deepEqual(b.items[0]!.reasons, ['r'])
  assert.ok(!/undefined|NaN/.test(JSON.stringify(v)))
})

test('Codex screens r1 F2: a Global region is shown as a region, never as "open to all"', () => {
  const v = describeEvent(
    {
      ...base,
      evidence: { listingType: 'bounty', source: 'superteam', title: 'T' },
      id: 'g',
      requirements: { eligibility: 'Applicants must be students', region: ['Global'] },
      type: 'opportunity',
    } as BriefEvent,
    now,
  )
  assert.ok(v.chips.includes('Region: Global'))
  assert.ok(!JSON.stringify(v).includes('Open to'))
  assert.ok(v.details.some((d) => d.label === 'Who can apply' && d.value === 'Applicants must be students'))
})

test('sc3 fix: every runner-up variant that names an alert is said as "today\'s one"', async () => {
  const { feedOnly } = await import('./describe-event.ts')
  for (const line of [
    "BONK's 18% rise is something you only hold and do not follow, so it was not sent as an alert and stayed in your feed.",
    'SOL fell 9% is from 3 days ago, too old to send as an alert, so it stayed in your feed.',
    'X is not urgent or close enough to your interests for an alert, so it stayed in your feed.',
    'X mattered just as much, but only one alert is sent at a time, so it stayed in your feed.',
  ]) {
    const out = feedOnly(line)
    assert.ok(!/alert|notif/i.test(out), out)
    assert.ok(out.includes("today's one"), out)
  }
  assert.equal(
    feedOnly('X also qualified, but Y mattered more to you, so it stayed in your feed.'),
    'X also qualified, but Y mattered more to you, so it stayed in your feed.',
  )
})

test("the What waited line names today's one instead of repeating its figure (Codex cgattr r2)", async () => {
  const { waitedLine } = await import('./describe-event.ts')
  assert.equal(
    waitedLine("JUP's 9.7% fall also qualified, but JUP's 11.2% fall mattered more to you, so it stayed in your feed."),
    "JUP's 9.7% fall also qualified, but today's one mattered more to you, so it stayed in your feed.",
  )
  assert.equal(
    waitedLine('"Two\nlines" also qualified, but "A\nB" mattered more to you, so it stayed in your feed.'),
    '"Two\nlines" also qualified, but today\'s one mattered more to you, so it stayed in your feed.',
  )
  // Every other variant only goes through feedOnly.
  assert.equal(
    waitedLine('X mattered just as much, but only one alert is sent at a time, so it stayed in your feed.'),
    "X mattered just as much, but only one is picked as today's one.",
  )
})
