/// <reference types="jest" />
// Discover adversary r12. Spec: "Discover asks the backend for new data only while it is the tab in front, and coming
// back to it shows current data again once due."
// Rows read 30 minutes ago are far past the five-minute refresh (discover-api.ts useFeed: staleTime 2.5 min,
// refetchInterval 5 min). On coming back to the tab nothing asks again: the interval restarts from the return, so the
// user looks at 30-minute-old trending pools and listings for up to five more minutes, with no line saying so.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
let mockFocus: (() => (() => void) | undefined) | undefined
let mockBlur: (() => void) | undefined
jest.mock('expo-router', () => ({
  router: { navigate: () => {} },
  useFocusEffect: (cb: () => (() => void) | undefined) => {
    const { useEffect } = require('react')
    useEffect(() => {
      mockFocus = cb
      mockBlur = cb() ?? undefined
    }, [cb])
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const urls: string[] = []
const answering = jest.fn(async (url: string) => {
  urls.push(url)
  const body = url.includes('/discover')
    ? { jobs: [], now: NOW, opportunities: [], sdk: [] }
    : url.includes('/trending')
      ? { data: [{ attributes: { address: 'a', name: 'SHACK / SOL' }, id: 'solana_a' }] }
      : [{ current_price: 1, id: 'c', name: 'C', price_change_percentage_24h: 5, symbol: 'c', total_volume: 5e6 }]
  return { headers: { get: () => 'MISS' }, json: async () => body, ok: true, status: 200 }
})
global.fetch = answering as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  jest.useFakeTimers()
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  urls.length = 0
})
afterEach(() => {
  qc.clear()
  jest.useRealTimers()
})

test('coming back to Discover after 30 minutes asks the backend again soon, not only after another five minutes', async () => {
  await render(wrap(<BriefFeatureDiscover />))
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100)
  })
  expect(screen.getByText('SHACK / SOL')).toBeTruthy()
  expect(urls.length).toBe(3)

  await act(async () => mockBlur!()) // another tab in front for 30 minutes
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30 * 60_000)
  })
  expect(urls.length).toBe(3) // nothing asked while behind, as the spec wants

  await act(async () => {
    mockBlur = mockFocus!()
  })
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10_000)
  })
  expect(urls.length).toBe(6) // the three lists are read again once the user is back
})
