/// <reference types="jest" />
// Discover adversary r3. Spec: "Each section fails on its own: a failed section shows an error with Try again, and
// the other sections keep showing." Opportunities, Jobs and Releases are three sections. One of the three lists
// arriving unreadable (here the releases) must not blank the other two, which arrived fine.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const listing = (id: string, listingType: string) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: { listingType, source: 'superteam', title: `Listing ${id}` },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
})
let answers: Record<string, unknown>
global.fetch = jest.fn(async (url: string) => {
  const key = url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
  return { json: async () => answers[key], ok: true, status: 200 }
}) as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  answers = { movers: [], trending: { data: [] } }
})
afterEach(() => qc.clear())

test('a releases list that is not a list does not blank the opportunities and jobs that arrived fine', async () => {
  answers.lists = {
    jobs: [listing('job1', 'project')],
    now: NOW,
    opportunities: [listing('bounty1', 'bounty')],
    sdk: 'not a list',
  }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('We could not load the SDK versions')).toBeTruthy()
  expect(screen.getByText('Listing bounty1')).toBeTruthy()
  expect(screen.getByText('Listing job1')).toBeTruthy()
})
