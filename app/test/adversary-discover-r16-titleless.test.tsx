/// <reference types="jest" />
// Discover adversary r16. Spec: "Real data or a clear error: no placeholders" and "A stored row that cannot be read is
// left out". The backend lists an open Superteam listing that has no title (the collector stores a listing whose detail
// has none), and the screen draws it as the made-up title "Untitled listing". A web find without a title is already
// left out (listable() in discover-api.ts); a Superteam listing is drawn from the same title.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: () => {} } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const row = (id: string, listingType: string, evidence: Record<string, unknown> = {}) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: { listingType, source: 'superteam', ...evidence },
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
})
afterEach(() => qc.clear())

test('an open bounty and an open project with no title are not drawn as "Untitled listing"', async () => {
  answers = {
    lists: {
      jobs: [row('job_notitle', 'project'), row('job_ok', 'project', { title: 'A real job' })],
      now: NOW,
      opportunities: [row('op_notitle', 'bounty'), row('op_ok', 'bounty', { title: 'A real bounty' })],
      sdk: [],
    },
    movers: [],
    trending: { data: [] },
  }
  await render(wrap(<BriefFeatureDiscover />))
  expect(await screen.findByText('A real bounty')).toBeTruthy()
  await waitFor(() => expect(screen.getByText('A real job')).toBeTruthy())
  expect(screen.queryAllByText('Untitled listing')).toHaveLength(0)
})
