/// <reference types="jest" />
// Adversary sc2 against feat/app-screens 65eacc2. Harness as in brief-screens.test.tsx.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useLocalSearchParams: () => ({}),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/brief/brief-team-response', () => ({
  BriefTeamResponse: ({ eventId }: { eventId: string }) => {
    const { Text } = jest.requireActual('react-native')
    return <Text>{`TEAM:${eventId}`}</Text>
  },
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
let body: unknown
global.fetch = jest.fn(async () => ({ json: async () => body, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $replay.set(REPLAY_PERSONAS[3])
})
afterEach(() => qc.clear())

// Spec: "the Team response signing card (devnet memo) only for market events". Event ids carry their type
// (backend/src/id.ts at e0703a2: pm_ price move, lw_ liquidity withdrawal, op_ opportunity, sdk_ SDK major).
// A tap on an SDK or opportunity event that has left the brief must not offer to sign a team response.
test.each([
  'sdk_0123456789abcdef0123456789abcdef',
  'op_0123456789abcdef0123456789abcdef',
  'sample_bounty_video',
  'sample_sdk_kit3',
])('a not-found %s event page offers no Team response card', async (id) => {
  body = { items: [], now: '2026-12-11T14:05:00.000Z', sample: false }
  $replay.set(null)
  await render(wrap(<BriefFeatureEvent eventId={id} />))
  expect(await screen.findByText('We could not find this event')).toBeTruthy()
  expect(screen.queryByText(/TEAM:/)).toBeNull()
})

// Codex screens r1 F1: a page that cannot find its event offers no signing at all, whatever the id.
test('a not-found page for a market-looking id offers no Team response either', async () => {
  const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
  await render(wrap(<BriefFeatureEvent eventId="pm_0123456789abcdef0123456789abcdef" />))
  expect(await screen.findByText('We could not find this event')).toBeTruthy()
  expect(screen.queryByText(/^TEAM:/)).toBeNull()
})
