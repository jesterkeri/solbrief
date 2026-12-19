/// <reference types="jest" />
// Discover adversary r19: the event page "shows the event as the newest read of it (Discover's or the Brief's) has it".
// After a failed refresh of one list, Discover keeps that list's rows from the earlier read (asOf is the earlier time)
// but the lists object carries the NEW read's `now`. The event page compares that new `now` with the brief's, so rows
// kept from T1 beat a brief read at T2 (T1 < T2 < T3), and the page shows the older read of the event.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Text } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ router: { navigate: () => {} }, useFocusEffect: () => {} }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const T1 = '2026-12-19T10:00:00.000Z'
const T2 = '2026-12-19T11:00:00.000Z'
const T3 = '2026-12-19T12:00:00.000Z'
const job = (deadline: string) => ({
  deadline,
  evidence: {
    listingType: 'project',
    source: 'superteam',
    title: 'Build a thing',
    url: 'https://superteam.fun/earn/listing/x',
  },
  id: 'op_job',
  observedAt: '2026-12-10T12:00:00.000Z',
  subject: { listingSlug: 'x' },
  type: 'opportunity',
})

const { parseDiscover, keepShown } = require('@/features/brief/data/discover-api')
const { useBriefEvent } = require('@/features/brief/data/use-brief-event')
const { briefKey } = require('@/features/brief/data/brief-api')
const { briefQuery } = require('@/features/brief/data/profile')
const { $profile } = require('@/features/brief/data/profile-store')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  global.fetch = (async () => ({
    headers: { get: () => null },
    json: async () => ({}),
    ok: false,
    status: 500,
  })) as never
})
afterEach(() => qc.clear())

test("rows Discover kept from an earlier read do not beat a newer brief's read of the event", async () => {
  // T1: Discover read the job with deadline 22 Dec.
  const first = parseDiscover({ jobs: [job('2026-12-22T00:00:00.000Z')], now: T1, opportunities: [], sdk: [] })
  // T2: the collector moved the deadline to 30 Dec; the brief read at T2 has it.
  qc.setQueryData(briefKey(briefQuery($profile.get()), false), {
    items: [{ event: job('2026-12-30T00:00:00.000Z'), push: false, reasons: [] }],
    now: T2,
    push: null,
    sample: false,
  })
  // T3: Discover's jobs list came back unreadable, so its T1 rows are kept (asOf.jobs is still T1).
  const kept = keepShown(parseDiscover({ jobs: 'broken', now: T3, opportunities: [], sdk: [] }), first)
  expect(kept.asOf.jobs).toBe(T1)
  qc.setQueryData(['discover', 'lists'], kept)

  function Page() {
    const { item } = useBriefEvent('op_job')
    return <Text>{`deadline ${item?.event.deadline ?? 'none'}`}</Text>
  }
  await render(wrap(<Page />))
  expect(screen.getByText('deadline 2026-12-30T00:00:00.000Z')).toBeTruthy()
})
