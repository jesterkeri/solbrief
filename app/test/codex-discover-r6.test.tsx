/// <reference types="jest" />
// Codex Discover review, round 6, finding 1 (blocking). A brief read at 12:00 sees a listing closing at 14:00 and
// writes "It closes in 2 hours." Superteam moves the deadline to 16:00 and Discover reads it 20 seconds later. Opened
// from Discover with that brief still kept, the event page said "4 hours left" above the reason "It closes in 2 hours".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useFocusEffect: () => {},
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const BRIEF_AT = '2026-12-19T12:00:00.000Z'
const DISCOVER_AT = '2026-12-19T12:00:20.000Z'
const listing = (deadline: string | undefined) => ({
  ...(deadline ? { deadline } : {}),
  evidence: { listingType: 'bounty', source: 'superteam', title: 'Build a Seeker app' },
  id: 'opp_seeker',
  observedAt: '2026-12-19T11:00:00.000Z',
  requirements: { skills: ['Rust'] },
  subject: { listingSlug: 'build-a-seeker-app' },
  type: 'opportunity',
})
const brief = {
  items: [
    {
      event: listing('2026-12-19T14:00:00.000Z'),
      push: false,
      reasons: ['It matches your skills: Rust.', 'It closes in 2 hours.'],
    },
  ],
  now: BRIEF_AT,
  push: null,
  sample: false,
}

global.fetch = jest.fn(async () => ({
  headers: { get: () => null },
  json: async () => brief,
  ok: true,
  status: 200,
})) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { recountReasons } = require('@/features/brief/data/describe-event')
const { parseDiscover } = require('@/features/brief/data/discover-api')
const { briefKey } = require('@/features/brief/data/brief-api')
const { briefQuery } = require('@/features/brief/data/profile')
const { $profile } = require('@/features/brief/data/profile-store')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
})
afterEach(() => qc.clear())

const open = async (deadline: string | undefined) => {
  qc.setQueryData(briefKey(briefQuery($profile.get()), false), brief)
  qc.setQueryData(
    ['discover', 'lists'],
    parseDiscover({ jobs: [], now: DISCOVER_AT, opportunities: [listing(deadline)], sdk: [] }),
  )
  await render(wrap(<BriefFeatureEvent eventId="opp_seeker" />))
}

test("the deadline reason counts from Discover's newer read, as the countdown above it does", async () => {
  await open('2026-12-19T16:00:00.000Z')
  expect(await screen.findByText('4 hours left')).toBeTruthy()
  expect(screen.getByText('It closes in 4 hours.')).toBeTruthy()
  expect(screen.queryByText('It closes in 2 hours.')).toBeNull()
  // The reasons that come from the person's profile stay.
  expect(screen.getByText('It matches your skills: Rust.')).toBeTruthy()
})

test('the deadline reason goes when the newer read has no deadline', async () => {
  await open(undefined)
  expect(await screen.findByText('It matches your skills: Rust.')).toBeTruthy()
  expect(screen.queryByText(/It closes in/)).toBeNull()
})

test('the recount keeps other reasons, rounds as the ranker does, and drops a passed or unreadable deadline', () => {
  const at = new Date(BRIEF_AT)
  const why = ['You follow JUP.', 'It closes in 2 hours.']
  expect(recountReasons(why, '2026-12-19T12:40:00.000Z', at)).toEqual([
    'You follow JUP.',
    'It closes in under an hour.',
  ])
  expect(recountReasons(why, '2026-12-19T13:00:00.000Z', at)).toEqual(['You follow JUP.', 'It closes in 1 hour.'])
  expect(recountReasons(why, '2026-12-22T12:00:00.000Z', at)).toEqual(['You follow JUP.', 'It closes in 3 days.'])
  expect(recountReasons(why, '2026-12-19T11:00:00.000Z', at)).toEqual(['You follow JUP.'])
  expect(recountReasons(why, 'not a date', at)).toEqual(['You follow JUP.'])
  // Text that only starts like the deadline reason is not it.
  expect(recountReasons(['It closes in on a record.'], undefined, at)).toEqual(['It closes in on a record.'])
})
