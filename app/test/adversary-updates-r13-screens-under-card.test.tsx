/// <reference types="jest" />
// Adversary, updates round 13. Spec: "The card never covers the tab bar, and every screen can scroll its last lines
// clear of the card." The card is mounted over every route by the root layout, including the event page, which does
// not use Screen. While the card shows (space set by its onLayout), the event page's own scroll must end with room
// for it, as Screen does.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) =>
      k === 'profile:v1' ? JSON.stringify({ done: true, tokens: ['JUP'], watch: { market: true } }) : undefined,
    set: () => undefined,
  }),
}))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const replayBrief = require('./fixtures/brief-replay-market.json')
const live = { ...replayBrief, sample: false }
global.fetch = jest.fn(async () => ({ json: async () => live, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { UpdateCardSpace } = require('@/features/shell/data-access/use-update-card-space')

// What the card reports once it is laid out: bottom 96 + 10, a 200 high card, 16 gap.
const SPACE = 10 + 96 + 200 + 16

test('the event page lets its last lines scroll clear of the update card', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(
    <QueryClientProvider client={qc}>
      <UpdateCardSpace.Provider value={{ setSpace: () => {}, space: SPACE }}>
        <BriefFeatureEvent eventId="sample_jup_withdrawal" />
      </UpdateCardSpace.Provider>
    </QueryClientProvider>,
  )
  expect(await screen.findByText("Today's one")).toBeTruthy()
  let scroll = screen.getByText("Today's one").parent
  while (scroll && scroll.type !== 'RCTScrollView') scroll = scroll.parent
  expect(scroll).toBeTruthy()
  const pad = StyleSheet.flatten(scroll!.props.contentContainerStyle).paddingBottom as number
  expect(pad).toBeGreaterThanOrEqual(SPACE)
  // Harness only (adversary updates r14): a client left uncleared keeps a --runInBand run alive for 5 minutes.
  qc.clear()
})
