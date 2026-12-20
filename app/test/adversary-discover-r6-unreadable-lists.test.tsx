/// <reference types="jest" />
// Discover adversary r6. Spec: "An answer whose rows cannot be read is a failed read, never shown as 'nothing there'"
// and "Rows already shown stay after a failed refresh, with a line saying it could not update."
// r5 applied this to trending and movers only. A /discover list whose rows are all unreadable to the app (here: the
// evidence is not an object, so the brief parser drops every row) is turned into an empty list, so the section says
// "No open ... right now" and the rows shown before vanish. Likewise a movers answer whose 100 coins have readable
// figures but no symbol (a renamed field) is drawn as "No Solana coin traded enough to rank".
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const listing = (id: string, extra: Record<string, unknown> = {}) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: { listingType: 'bounty', source: 'superteam', title: `Listing ${id}` },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: { listingSlug: id },
  type: 'opportunity',
  ...extra,
})
const unreadable = (n: number) => Array.from({ length: n }, (_, i) => listing(`bad${i}`, { evidence: 'not an object' }))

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
  answers = { lists: { jobs: [], now: NOW, opportunities: [], sdk: [] }, movers: [], trending: { data: [] } }
})
afterEach(() => qc.clear())

test('lists: a refresh whose opportunities are all unreadable keeps the rows shown and says it could not update', async () => {
  answers.lists = { jobs: [], now: NOW, opportunities: [listing('good1')], sdk: [] }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('Listing good1')).toBeTruthy()
  answers.lists = { jobs: [], now: NOW, opportunities: unreadable(10), sdk: [] }
  await qc.refetchQueries({ queryKey: ['discover', 'lists'] })
  // Waits for the redraw after the refresh: the rows were already there before it, so they alone do not show it.
  await waitFor(() => expect(screen.getAllByText(/We could not update the opportunities/).length).toBeGreaterThan(0))
  expect(screen.queryByText('Listing good1')).toBeTruthy()
  expect(screen.queryByText('No open bounty or hackathon right now.')).toBeNull()
})

test('lists: a first answer of ten unreadable opportunities is an error, not "No open bounty or hackathon right now."', async () => {
  answers.lists = { jobs: [], now: NOW, opportunities: unreadable(10), sdk: [] }
  await render(wrap(<BriefFeatureDiscover />))
  await waitFor(() => expect(screen.queryByLabelText('Loading the opportunities')).toBeNull())
  expect(screen.queryByText('No open bounty or hackathon right now.')).toBeNull()
  expect(screen.getAllByText(/We could not load the opportunities/).length).toBeGreaterThan(0)
})

test('movers: 100 coins with readable figures but no symbol are an error, not "No Solana coin traded enough to rank"', async () => {
  answers.movers = Array.from({ length: 100 }, (_, i) => ({
    current_price: 2.5,
    id: `coin${i}`,
    name: `Coin ${i}`,
    price_change_percentage_24h: i % 2 ? 10 : -10,
    total_volume: 5_000_000,
  }))
  await render(wrap(<BriefFeatureDiscover />))
  await waitFor(() => expect(screen.queryByLabelText('Loading the top movers')).toBeNull())
  expect(screen.queryByText('No Solana coin traded enough to rank.')).toBeNull()
  expect(screen.getAllByText(/We could not load the top movers/).length).toBeGreaterThan(0)
})
