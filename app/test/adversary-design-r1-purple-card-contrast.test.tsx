/// <reference types="jest" />
// Adversary design r1. Pulled liquidity is a purple card (event-look.ts), and the event page switches its text
// to white on purple (brief-feature-event.tsx: `purple`). The feed does not: a pulled-liquidity card that is
// NOT today's one keeps dark ink on the purple gradient, so its 14 px reason lines (76% ink) are about 3.4:1 at
// the light corner and 2.6:1 at the dark one, and "Details" is 3.05:1 at the dark corner. Spec 5: text is
// readable against its background. WCAG AA for small text is 4.5:1.
//
// Fixture: the two real events of test/fixtures/brief-live-jup-work.json (backend GET /brief, written by the
// repo), with only `push` (and the brief's top-level push id) swapped, which is what the ranker returns when the video bounty outranks the
// withdrawal (test/fixtures/brief-live-work-bonk.json has the bounty as today's one the same way).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const real = require('./fixtures/brief-live-jup-work.json')
const withdrawal = real.items.find((i: { event: { type: string } }) => i.event.type === 'liquidity_withdrawal')
const bounty = real.items.find((i: { event: { type: string } }) => i.event.type === 'opportunity')
const brief = {
  ...real,
  items: [
    { ...bounty, push: true },
    { ...withdrawal, push: false },
  ],
  push: bounty.event.id,
}
global.fetch = jest.fn(async () => ({ json: async () => brief, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

type RGB = [number, number, number]
function parse(c: string): { rgb: RGB; alpha: number } {
  const m = c.match(/^rgba?\(([^)]+)\)$/)
  if (m) {
    const p = m[1]!.split(',').map(Number)
    return { alpha: p[3] ?? 1, rgb: [p[0]!, p[1]!, p[2]!] }
  }
  const h = c.replace('#', '')
  return { alpha: 1, rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB }
}
const lum = ([r, g, b]: RGB) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
function contrast(fg: string, bg: string) {
  const b = parse(bg).rgb
  const f = parse(fg)
  const over = f.rgb.map((v, i) => v * f.alpha + b[i]! * (1 - f.alpha)) as RGB
  const [hi, lo] = [lum(over), lum(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test("text on a pulled-liquidity card that is not today's one is readable against the purple", async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <BriefFeatureFeed />
    </QueryClientProvider>,
  )
  const cards = await screen.findAllByRole('button', { name: /pulled from a JUP pool/ })
  const card = cards[0]!
  const stops = (StyleSheet.flatten(card.props.style).backgroundImage as string).match(/#[0-9A-Fa-f]{6}/g)!
  expect(stops.length).toBe(2)
  const weak: string[] = []
  for (const line of [within(card).getByText(withdrawal.reasons.join(' ')), within(card).getByText('Details')]) {
    const color = StyleSheet.flatten(line.props.style).color as string
    for (const bg of stops) {
      const ratio = contrast(color, bg)
      if (ratio < 4.5)
        weak.push(`${String(line.props.children).slice(0, 24)}: ${color} on ${bg} = ${ratio.toFixed(2)}:1`)
    }
  }
  expect(weak).toEqual([])
})
