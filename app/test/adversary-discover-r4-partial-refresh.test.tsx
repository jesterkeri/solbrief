/// <reference types="jest" />
// Discover adversary r4. Spec: "Each section fails on its own: a failed section shows an error with Try again, and
// the other sections keep showing. Rows already shown stay after a failed refresh."
// The jobs list is shown, then a refresh of /discover answers with the jobs list unreadable (not a list) while the
// other two lists are fine. For the jobs section that refresh failed, so its rows must stay and the section says it
// could not update. Today the whole answer is replaced, and the jobs rows vanish behind a "could not load" error.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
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

test('a refresh whose jobs list is unreadable keeps the jobs rows already shown', async () => {
  answers.lists = {
    jobs: [listing('job1', 'project')],
    now: NOW,
    opportunities: [listing('bounty1', 'bounty')],
    sdk: [],
  }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('Listing job1')).toBeTruthy()
  answers.lists = {
    jobs: 'not a list',
    now: NOW,
    opportunities: [listing('bounty1', 'bounty')],
    sdk: [],
  }
  await qc.refetchQueries({ queryKey: ['discover', 'lists'] })
  // the failure is reported for the jobs section (either wording), so the refresh has been drawn
  await waitFor(() => expect(screen.getAllByText(/We could not (load|update) the jobs/).length).toBeGreaterThan(0))
  expect(screen.getByText('Listing bounty1')).toBeTruthy()
  // the other section is untouched, and the jobs rows stay
  expect(screen.getByText('Listing job1')).toBeTruthy()
})
