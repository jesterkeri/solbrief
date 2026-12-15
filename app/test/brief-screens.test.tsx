/// <reference types="jest" />
// The Brief feed and the event page drawn from the backend's real GET /brief?replay=1 output
// (test/fixtures/brief-replay-*.json were written by backend/src/index.ts, feat/brief-api a297fc5).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

const mockNavigate = jest.fn()
const mockParams = { id: 'sample_jup_withdrawal' }
jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  router: { back: jest.fn(), canGoBack: () => true, navigate: (...a: unknown[]) => mockNavigate(...a) },
  useLocalSearchParams: () => mockParams,
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/brief/brief-team-response', () => ({
  BriefTeamResponse: ({ eventId, team }: { eventId: string; team?: string }) => {
    const { Text } = jest.requireActual('react-native')
    return <Text>{`TEAM:${eventId}:${team}`}</Text>
  },
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const fixtures: Record<string, unknown> = {
  '': require('./fixtures/brief-replay-quiet.json'),
  'token=JUP&hold=BONK:500': require('./fixtures/brief-replay-market.json'),
}
const urls: string[] = []
global.fetch = jest.fn(async (url: string) => {
  urls.push(url)
  const q = decodeURIComponent(url.split('?')[1] ?? '').replace(/^replay=1&?/, '')
  return { json: async () => fixtures[q], ok: q in fixtures, status: q in fixtures ? 200 : 404 }
}) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockNavigate.mockReset()
  urls.length = 0
})
afterEach(() => qc.clear())

test('a new user without a profile sees setup, not a brief', async () => {
  $replay.set(null)
  await render(wrap(<BriefFeatureFeed />))
  expect(screen.getByText('Sol Brief')).toBeTruthy()
  expect(urls).toEqual([])
})

test('Demo replay for the token watcher: the JUP withdrawal is today’s one, BONK waits', async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  expect(urls[0]).toBe('https://api.example.invalid/brief?replay=1&token=JUP&hold=BONK:500')
  expect(screen.getByText("Today's one")).toBeTruthy()
  expect(screen.getByText('One thing today.')).toBeTruthy()
  expect(screen.getByText(/You follow JUP\./)).toBeTruthy()
  expect(screen.getByText('BONK is up 18%')).toBeTruthy()
  expect(screen.getByText(/Demo replay: Tokens and assets/)).toBeTruthy()
  expect(screen.getByText('Sample events.')).toBeTruthy()
  await fireEvent.press(screen.getByText('$1.2M pulled from a JUP pool'))
  expect(mockNavigate).toHaveBeenCalledWith({ params: { id: 'sample_jup_withdrawal' }, pathname: '/event/[id]' })
})

test('the event page shows why, what waited, the details and the team response, and invents no link', async () => {
  $replay.set(REPLAY_PERSONAS[0])
  mockParams.id = 'sample_jup_withdrawal'
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  expect(screen.getByText('Why this is your one')).toBeTruthy()
  expect(screen.getByText('What waited')).toBeTruthy()
  expect(screen.getByText(/BONK's 18% rise/)).toBeTruthy()
  expect(screen.getByText('$1.2M, one transaction')).toBeTruthy()
  expect(screen.getByText('TEAM:sample_jup_withdrawal:JUP')).toBeTruthy()
  expect(screen.queryByText(/Solscan/)).toBeNull()
  expect(screen.getByText('Sample event for Demo replay, not live data.')).toBeTruthy()
})

test('a quiet day says so and still lists what happened', async () => {
  $replay.set(REPLAY_PERSONAS[3])
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('Nothing needed you today')).toBeTruthy()
  expect(screen.getByText('Quiet today.')).toBeTruthy()
  expect(screen.queryByText("Today's one")).toBeNull()
  // Codex screens r2 F2: replay is a fixed sample; it promises no watching.
  expect(screen.queryByText(/keep watching/i)).toBeNull()
})

test('a server error is shown, not an empty brief', async () => {
  $replay.set({ ...REPLAY_PERSONAS[1], query: 'skill=Nope' })
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('We could not load your brief')).toBeTruthy()
  expect(screen.getByText('The server answered 404 for your brief.')).toBeTruthy()
})
