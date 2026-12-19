/// <reference types="jest" />
// Discover adversary r7: seeded mutation of the real CoinGecko answers and of stored listings. Whatever the parsers
// let through must be a figure that is possible, and whatever describeEvent prints must hold no exponent text,
// NaN, Infinity, "undefined" or "null".
import { describeEvent } from '@/features/brief/data/describe-event'
import { parseDiscover, parseMovers, parseTrending } from '@/features/brief/data/discover-api'

const markets = require('@/features/brief/data/fixtures/solana-ecosystem-markets.json')
const trending = require('@/features/brief/data/fixtures/solana-trending-pools.json')

let seed = 23757
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!
const WEIRD: unknown[] = [
  null,
  '',
  ' ',
  'abc',
  '-1',
  '-0',
  0,
  -1,
  1e21,
  1e-9,
  '1e999',
  '1e5',
  '0x10',
  [],
  {},
  true,
  'NaN',
  'Infinity',
  '5 ',
  '.5',
  '5.',
  -100,
  -100.0001,
  100,
  1e308,
  '1'.repeat(400),
  '\u{1F600}',
  '0.0000000000000001',
]
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
function mutate(node: unknown, depth = 0): void {
  if (typeof node !== 'object' || node === null) return
  const keys = Object.keys(node)
  for (const k of keys) {
    const v = (node as Record<string, unknown>)[k]
    if (rnd() < 0.04) (node as Record<string, unknown>)[k] = pick(WEIRD)
    else if (depth < 4) mutate(v, depth + 1)
  }
}
const BAD = /NaN|Infinity|undefined|null|e\+|\de-\d/

describe('fuzz', () => {
  test('trending invariants', () => {
    for (let i = 0; i < 1500; i++) {
      const body = clone(trending)
      mutate(body)
      let out
      try {
        out = parseTrending(body)
      } catch {
        continue
      }
      expect(out.length).toBeLessThanOrEqual(6)
      expect(new Set(out.map((p: { id: string }) => p.id)).size).toBe(out.length)
      for (const p of out) {
        expect(p.name.trim()).toBe(p.name)
        expect(p.name.length).toBeGreaterThan(0)
        for (const f of [p.change24h, p.liquidityUsd, p.priceUsd, p.volume24hUsd])
          if (f !== null) expect(Number.isFinite(f)).toBe(true)
        if (p.change24h !== null) expect(p.change24h).toBeGreaterThanOrEqual(-100)
        if (p.priceUsd !== null) expect(p.priceUsd).toBeGreaterThan(0)
        for (const f of [p.liquidityUsd, p.volume24hUsd]) if (f !== null) expect(f).toBeGreaterThanOrEqual(0)
      }
    }
  })
  test('movers invariants', () => {
    for (let i = 0; i < 1500; i++) {
      const body = clone(markets)
      mutate(body)
      let out
      try {
        out = parseMovers(body)
      } catch {
        continue
      }
      const all = [...out.gainers, ...out.losers]
      expect(out.gainers.length).toBeLessThanOrEqual(5)
      expect(out.losers.length).toBeLessThanOrEqual(5)
      expect(new Set(all.map((m: { id: string }) => m.id)).size).toBe(all.length)
      for (const m of all) {
        expect(m.volume24hUsd).toBeGreaterThanOrEqual(100000)
        // A missing price is shown as missing; a given one is never zero or below (Codex discover r1 F7).
        if (m.priceUsd !== null) expect(m.priceUsd).toBeGreaterThan(0)
        expect(m.change24h).toBeGreaterThanOrEqual(-100)
        expect(m.name.length).toBeGreaterThan(0)
        expect(m.symbol.length).toBeGreaterThan(0)
        expect(Number.isFinite(m.change24h)).toBe(true)
      }
      for (let j = 1; j < out.gainers.length; j++)
        expect(out.gainers[j - 1].change24h).toBeGreaterThanOrEqual(out.gainers[j].change24h)
    }
  })
  test('listing text', () => {
    const NOW = '2026-12-18T12:00:00.000Z'
    const base = (type: string, ev: object, subject: object) => ({
      deadline: '2026-12-21T12:00:00.000Z',
      evidence: {
        listingType: 'bounty',
        rewardAmount: 1500,
        rewardToken: 'USDC',
        source: 'superteam',
        title: 'T',
        url: 'https://x.test/a',
        sponsor: 'S',
        deadlineQuote: 'December 21',
        ...ev,
      },
      id: 'a1',
      observedAt: '2026-12-17T12:00:00.000Z',
      requirements: { skills: ['a'], region: ['Nigeria'], eligibility: 'all' },
      subject: { listingSlug: 'a1', ...subject },
      type,
    })
    for (let i = 0; i < 3000; i++) {
      const type = pick(['opportunity', 'sdk_major'])
      const ev = type === 'sdk_major' ? { source: 'npm', major: 3, version: '3.0.0', url: 'https://npm.test/x' } : {}
      const e = base(type, ev, type === 'sdk_major' ? { pkg: '@solana/kit' } : {})
      // Only the figure and date fields are mutated; free text is the listing's own words.
      const E = e as Record<string, any>
      if (rnd() < 0.5) E.deadline = pick(WEIRD)
      if (rnd() < 0.5) E.observedAt = pick(WEIRD)
      if (rnd() < 0.7) E.evidence.rewardAmount = pick(WEIRD)
      const d = parseDiscover({ jobs: [], now: NOW, opportunities: [e], sdk: [] })
      for (const ev2 of d.opportunities ?? []) {
        const v = describeEvent(ev2, new Date(NOW))
        const figures = [
          v.title.replace(ev2.evidence.title ?? '', ''),
          ...v.chips.map((c: string) => c.replace(ev2.evidence.rewardToken ?? '', '').replace(/Region: .*/, '')),
          ...v.details
            .filter((x: { label: string }) =>
              ['Reward', 'Deadline', 'Released', 'Observed', 'New version'].includes(x.label),
            )
            .map((x: { value: string }) => x.value.replace(ev2.evidence.rewardToken ?? '', '')),
        ]
        const text = figures.join(' | ')
        if (BAD.test(text)) throw new Error(`bad text: ${text}\n${JSON.stringify(ev2)}`)
      }
    }
  })
})
