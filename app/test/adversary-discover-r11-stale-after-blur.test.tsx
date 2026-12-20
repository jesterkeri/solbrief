/// <reference types="jest" />
// Discover adversary r11. Spec: "Discover asks the backend for new data only while it is the tab in front."
// A market answer the proxy marks STALE is asked again up to three more times, 3 s apart (STALE_TRIES, STALE_WAIT_MS).
// Those asks are made by the query function itself, which never looks at whether the tab is still in front, so a user
// who switches to another tab right after the first STALE answer still sends the later asks from Discover.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
// useFocusEffect runs its effect once, and keeps its cleanup so the test can move to another tab (blur).
let mockBlur: (() => void) | undefined
jest.mock('expo-router', () => ({
  router: { navigate: () => {} },
  useFocusEffect: (cb: () => (() => void) | undefined) => {
    const { useEffect } = require('react')
    useEffect(() => {
      mockBlur = cb() ?? undefined
    }, [cb])
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'

const NOW = '2026-12-18T12:00:00.000Z'
const pool = (name: string) => ({
  attributes: { address: `addr-${name}`, name, price_change_percentage: { h24: '3' } },
  id: `solana_addr-${name}`,
})
const urls: string[] = []
const answering = jest.fn(async (url: string) => {
  urls.push(url)
  const lists = { jobs: [], now: NOW, opportunities: [], sdk: [] }
  const body = url.includes('/discover')
    ? lists
    : url.includes('/trending')
      ? { data: [pool('OLD / SOL')] }
      : [{ current_price: 1, id: 'c', name: 'C', price_change_percentage_24h: 5, symbol: 'c', total_volume: 5e6 }]
  const stale = url.includes('/trending')
  return {
    headers: { get: (h: string) => (h === 'x-cache' ? (stale ? 'STALE' : 'HIT') : null) },
    json: async () => body,
    ok: true,
    status: 200,
  }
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

test('after another tab comes to the front, Discover sends no further requests to the backend', async () => {
  await render(wrap(<BriefFeatureDiscover />))
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100)
  })
  const trending = () => urls.filter((u) => u.includes('/trending')).length
  expect(trending()).toBe(1) // the first, STALE answer; the screen is still waiting for a current one
  expect(screen.queryByText('OLD / SOL')).toBeNull()

  await act(async () => mockBlur!()) // the user opens another tab
  const before = urls.length
  await act(async () => {
    await jest.advanceTimersByTimeAsync(15_000)
  })
  expect(urls.slice(before)).toEqual([])
})
