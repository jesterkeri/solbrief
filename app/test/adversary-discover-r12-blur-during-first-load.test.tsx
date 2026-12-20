/// <reference types="jest" />
// Discover adversary r12. Spec: "A section stuck loading or empty after leaving and returning to the tab" is a defect, and
// "coming back to it shows current data again once due".
// Leaving the tab cancels the reads in flight with revert (useFeed in discover-api.ts). A section whose FIRST read was
// still going goes back to "pending" with nothing fetching, and coming back to the tab starts no read (the query is the
// same one and the interval is five minutes), so its spinner stays until the next five-minute tick or a manual pull.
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
const pool = {
  attributes: { address: 'addr-1', name: 'SHACK / SOL', price_change_percentage: { h24: '3' } },
  id: 'solana_addr-1',
}
const urls: string[] = []
const answering = jest.fn(async (url: string) => {
  urls.push(url)
  // The answer takes a moment, as a phone's network does.
  await new Promise((r) => setTimeout(r, 500))
  const body = url.includes('/discover')
    ? { jobs: [], now: NOW, opportunities: [], sdk: [] }
    : url.includes('/trending')
      ? { data: [pool] }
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

test('leaving the tab while the first read is going, then coming back, does not leave a section loading', async () => {
  await render(wrap(<BriefFeatureDiscover />))
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100)
  })
  expect(urls.length).toBe(3) // the three reads are on their way

  await act(async () => mockBlur!()) // the user taps another tab before any answer
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2_000)
  })
  await act(async () => {
    mockBlur = mockFocus!() // and comes back to Discover a moment later
  })
  await act(async () => {
    await jest.advanceTimersByTimeAsync(60_000)
  })
  expect(screen.queryByLabelText('Loading the trending pools')).toBeNull()
  expect(screen.getByText('SHACK / SOL')).toBeTruthy()
})
