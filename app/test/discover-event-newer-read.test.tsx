/// <reference types="jest" />
// When the event page takes Discover's newer read of an event the brief holds, the brief it returns holds that same
// read, so the page still finds the event in it (what waited after today's one is found by its place in the brief).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { Text } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ router: { navigate: () => {} }, useFocusEffect: () => {} }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-19T12:00:00.000Z'
const release = (id: string, publishedAt?: string) => ({
  evidence: {
    major: 12,
    ...(publishedAt ? { publishedAt } : {}),
    source: 'npm',
    url: 'https://www.npmjs.com/package/@solana/kit/v/12.1.0',
    version: '12.1.0',
  },
  id,
  observedAt: '2026-12-18T12:00:00.000Z',
  subject: { pkg: '@solana/kit' },
  type: 'sdk_major',
})

const { parseDiscover } = require('@/features/brief/data/discover-api')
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
afterEach(() => {
  qc.clear()
  jest.useRealTimers()
})

test("Discover's newer read replaces the event inside the returned brief too", async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] })
  jest.setSystemTime(Date.parse(NOW))
  const other = { ...release('sdk_other', '2026-12-01T09:00:00.000Z'), id: 'sdk_other' }
  qc.setQueryData(briefKey(briefQuery($profile.get()), false), {
    items: [
      { event: release('sdk_kit'), push: true, reasons: ['You follow @solana/kit'] },
      { event: other, push: false, reasons: [] },
    ],
    now: NOW,
    push: 'sdk_kit',
    runnerUp: 'sdk_other',
    sample: false,
  })
  jest.setSystemTime(Date.parse(NOW) + 60_000)
  qc.setQueryData(
    ['discover', 'lists'],
    parseDiscover({ jobs: [], now: NOW, opportunities: [], sdk: [release('sdk_kit', '2026-12-03T09:00:00.000Z')] }),
  )
  function Page() {
    const { item, brief } = useBriefEvent('sdk_kit')
    const at = item && brief ? brief.items.indexOf(item) : -2
    return (
      <Text>{`${item?.event.evidence.publishedAt ?? 'no date'} at ${at} then ${brief?.items[at + 1]?.event.id}`}</Text>
    )
  }
  await render(wrap(<Page />))
  expect(screen.getByText('2026-12-03T09:00:00.000Z at 0 then sdk_other')).toBeTruthy()
})
