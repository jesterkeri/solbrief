/// <reference types="jest" />
// Discover adversary r18: a Discover row opens the event page, which "shows the event as the newest read of it
// (Discover's or the Brief's) has it". An event the Brief does not hold (it holds a ranked handful, Discover lists up
// to 10 per section) is read from GET /events?id=; when that read fails, the page says it could not find the event,
// although Discover has just shown that very row with its version and date.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Text } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ router: { navigate: () => {} }, useFocusEffect: () => {} }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-19T12:00:00.000Z'
const dated = {
  evidence: {
    major: 12,
    publishedAt: '2026-12-03T09:00:00.000Z',
    source: 'npm',
    url: 'https://www.npmjs.com/package/@solana/kit/v/12.1.0',
    version: '12.1.0',
  },
  id: 'sdk_kit',
  observedAt: '2026-12-18T12:00:00.000Z',
  subject: { pkg: '@solana/kit' },
  type: 'sdk_major',
}

const { parseDiscover } = require('@/features/brief/data/discover-api')
const { useBriefEvent } = require('@/features/brief/data/use-brief-event')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  global.fetch = (async (url: string) => {
    if (String(url).includes('/events?id='))
      return { headers: { get: () => null }, json: async () => ({}), ok: false, status: 500 }
    return {
      headers: { get: () => null },
      json: async () => ({ items: [], now: NOW, push: null, sample: false }),
      ok: true,
      status: 200,
    }
  }) as unknown as typeof fetch
})
afterEach(() => qc.clear())

test('the event page falls back on the read Discover already holds when the event read fails', async () => {
  qc.setQueryData(['discover', 'lists'], parseDiscover({ jobs: [], now: NOW, opportunities: [], sdk: [dated] }))
  function Page() {
    const { item, error, loading } = useBriefEvent('sdk_kit')
    return (
      <Text>
        {item
          ? `${item.event.evidence.version} ${item.event.evidence.publishedAt}`
          : loading
            ? 'loading'
            : `no event: ${error?.message ?? 'not found'}`}
      </Text>
    )
  }
  await render(wrap(<Page />))
  await waitFor(() => expect(screen.queryByText('loading')).toBeNull(), { timeout: 3000 })
  expect(screen.getByText('12.1.0 2026-12-03T09:00:00.000Z')).toBeTruthy()
})

test("an older stored read of the event, kept from an earlier visit, does not beat Discover's newer read", async () => {
  const undated = { ...dated, evidence: { ...dated.evidence, publishedAt: undefined } }
  // The earlier visit (an alert tap, before npm's date came in), still in the cache.
  qc.setQueryData(['event', 'sdk_kit'], {
    items: [{ event: undated, push: false, reasons: [] }],
    now: '2026-12-10T12:00:00.000Z',
    push: null,
    sample: false,
  })
  qc.setQueryData(['discover', 'lists'], parseDiscover({ jobs: [], now: NOW, opportunities: [], sdk: [dated] }))
  function Page() {
    const { item } = useBriefEvent('sdk_kit')
    return (
      <Text>{item ? `${item.event.evidence.version} ${item.event.evidence.publishedAt ?? 'no date'}` : 'none'}</Text>
    )
  }
  await render(wrap(<Page />))
  expect(screen.getByText('12.1.0 2026-12-03T09:00:00.000Z')).toBeTruthy()
})
