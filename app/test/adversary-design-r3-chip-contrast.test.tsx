/// <reference types="jest" />
// Adversary design r3. The small chips on a purple card (the ones that carry the amount or the move, and on the
// event page "Observed 14:02 UTC, 11 Dec") are white 13 px text on a 20% white wash laid over the card's purple
// (brief-ui.tsx Chip, onCard="dark"). The purple was chosen so that plain white reaches 4.5:1 (#9945FF is 4.52:1),
// but the wash lightens the chip behind the text, so the text drops to 3.3:1 at the light corner of the gradient
// (#9945FF) and 4.36:1 at the dark corner (#7A2FDE). Spec 5: text is readable against its background; WCAG AA for
// 13 px bold text is 4.5:1. Today's one is purple whenever it is a pulled-liquidity event, the first thing a judge
// sees in Demo replay for "Tokens and assets".
//
// Fixture: test/fixtures/brief-replay-market.json (backend GET /brief?replay=1 for that person, written by the repo).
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
const brief = require('./fixtures/brief-replay-market.json')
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
const over = (top: string, under: RGB): RGB => {
  const t = parse(top)
  return t.rgb.map((v, i) => v * t.alpha + under[i]! * (1 - t.alpha)) as RGB
}
const contrast = (fg: RGB, bg: RGB) => {
  const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test("a chip on today's purple card is readable at both ends of the card's gradient", async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <BriefFeatureFeed />
    </QueryClientProvider>,
  )
  const card = (await screen.findAllByRole('button', { name: /pulled from a JUP pool/ }))[0]!
  const stops = (StyleSheet.flatten(card.props.style).backgroundImage as string).match(/#[0-9A-Fa-f]{6}/g)!
  expect(stops).toHaveLength(2)
  // Every text on the card that sits on its own translucent chip.
  const chips = within(card)
    .getAllByText(/.+/)
    .map((text) => ({ text, chip: text.parent! }))
    .filter(({ chip }) => {
      const bg = StyleSheet.flatten(chip.props.style)?.backgroundColor
      return typeof bg === 'string' && parse(bg).alpha < 1 && parse(bg).alpha > 0
    })
  expect(chips.length).toBeGreaterThan(0)
  const weak: string[] = []
  for (const { text, chip } of chips) {
    const ink = parse(StyleSheet.flatten(text.props.style).color as string).rgb
    const wash = StyleSheet.flatten(chip.props.style).backgroundColor as string
    for (const stop of stops) {
      const behind = over(wash, parse(stop).rgb)
      const ratio = contrast(ink, behind)
      if (ratio < 4.5) weak.push(`${String(text.props.children)}: ${wash} over ${stop} = ${ratio.toFixed(2)}:1`)
    }
  }
  expect(weak).toEqual([])
})
