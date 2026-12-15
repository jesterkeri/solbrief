/// <reference types="jest" />
// An alert can name an event newer than the brief the app holds. The event page asks the live backend once
// more for it, also while Demo replay runs, and stops asking when the event is really gone.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

const mockProfile = JSON.stringify({ done: true, tokens: ['JUP'], watch: { market: true } })
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => (k === 'profile:v1' ? mockProfile : undefined),
    set: () => undefined,
  }),
}))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const replayBrief = require('./fixtures/brief-replay-market.json')
// Live-shaped: the same events with sample false; "older" is the brief held before the alert's event came.
const newer = { ...replayBrief, sample: false }
const older = { ...newer, items: [], push: null, runnerUp: undefined }
let answers: unknown[] = []
// What GET /events?id= answers.
let stored: unknown = null
const urls: string[] = []
global.fetch = jest.fn(async (url: string) => {
  urls.push(url)
  if (url.includes('/events?')) {
    if (stored === 'offline') throw new TypeError('Network request failed')
    return { json: async () => stored ?? { error: 'not found' }, ok: !!stored, status: stored ? 200 : 404 }
  }
  const body = url.includes('replay=1')
    ? { ...replayBrief, items: [] }
    : answers.length > 1
      ? answers.shift()
      : answers[0]
  return { json: async () => body, ok: true, status: 200 }
}) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  urls.length = 0
  stored = null
  $replay.set(null)
})
afterEach(() => qc.clear())
const live = () => urls.filter((u) => u.includes('/brief') && !u.includes('replay=1')).length

test('an event missing from the first brief is found in a second one', async () => {
  answers = [older, newer]
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText("Today's one")).toBeTruthy()
  expect(live()).toBe(2)
})

test('an event that is gone is asked for once more, then reported, not asked for forever', async () => {
  answers = [older]
  await render(wrap(<BriefFeatureEvent eventId="pm_gone" />))
  expect(await screen.findByText('We could not find this event')).toBeTruthy()
  await new Promise((r) => setTimeout(r, 300))
  expect(live()).toBe(2)
  expect(urls.filter((u) => u.includes('/events?id=pm_gone'))).toHaveLength(1)
})

test('a live event opened while Demo replay runs is read from the live brief', async () => {
  answers = [newer]
  $replay.set(REPLAY_PERSONAS[0])
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  await waitFor(() => expect(screen.getByText("Today's one")).toBeTruthy())
  expect(live()).toBe(1)
  $replay.set(null)
})

test('an alert whose listing closed opens the listing, shown as closed (Codex alerts r2 F6)', async () => {
  answers = [older]
  stored = {
    event: {
      deadline: '2026-12-14T12:00:00.000Z',
      evidence: { source: 'superteam', title: 'Write a thread', url: 'https://superteam.fun/earn/listing/x' },
      id: 'op_x',
      observedAt: '2026-12-14T11:00:00.000Z',
      requirements: { skills: ['Writing'] },
      subject: { listingSlug: 'x' },
      type: 'opportunity',
    },
    now: '2026-12-14T12:00:01.000Z',
  }
  await render(wrap(<BriefFeatureEvent eventId="op_x" />))
  expect(await screen.findByText('No longer in your brief')).toBeTruthy()
  expect(screen.getByText(/Write a thread/)).toBeTruthy()
  expect(screen.getByText('Closed')).toBeTruthy()
})

test('an alert opened offline can be tried again (Codex alerts r2 F6)', async () => {
  answers = [older]
  stored = 'offline'
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText('Try again')).toBeTruthy()
  answers = [newer]
  await fireEvent.press(screen.getByText('Try again'))
  expect(await screen.findByText("Today's one")).toBeTruthy()
})
