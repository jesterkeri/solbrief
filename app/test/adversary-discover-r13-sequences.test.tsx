/// <reference types="jest" />
// Discover adversary r13 (no defect found; kept as a regression test). Random sequences of tab changes, pulls, Try again,
// filters, clock jumps and backend answers (good, failing, STALE, hanging, unreadable, one list unreadable) against the
// real screen with the app's own query settings (retry: 1). After every step: no request leaves while another tab is in
// front, a row once shown is never gone, no section says "nothing" while rows were shown, and a row is never described
// against a newer clock than its read. After the last step, with good answers and the tab in front, every section
// shows its rows within a poll and a retry. RUNS=500 for a longer run.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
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
const listsNow = () => {
  const now = new Date(Date.now()).toISOString()
  const deadline = new Date(Date.now() + 86_400_000).toISOString()
  return {
    jobs: [
      {
        deadline,
        evidence: { listingType: 'project', source: 'superteam', title: 'A job' },
        id: 'job1',
        observedAt: NOW,
        subject: { listingSlug: 'job1' },
        type: 'opportunity',
      },
    ],
    now,
    opportunities: [
      {
        deadline,
        evidence: { listingType: 'bounty', source: 'superteam', title: 'A bounty' },
        id: 'op1',
        observedAt: NOW,
        subject: { listingSlug: 'op1' },
        type: 'opportunity',
      },
    ],
    sdk: [
      {
        evidence: { major: 12, publishedAt: '2026-12-03T10:00:00.000Z', source: 'npm', version: '12.1.0' },
        id: 'sdk1',
        observedAt: NOW,
        subject: { pkg: '@solana/kit' },
        type: 'sdk_major',
      },
    ],
  }
}
const POOL = {
  attributes: { address: 'addr-1', name: 'SHACK / SOL', price_change_percentage: { h24: '3' } },
  id: 'solana_addr-1',
}
const COIN = {
  current_price: 1,
  id: 'c',
  name: 'Coin C',
  price_change_percentage_24h: 5,
  symbol: 'c',
  total_volume: 5e6,
}

type Mode = 'ok' | 'fail' | 'stale' | 'hang' | 'junk' | 'partial'
const mode: Record<string, Mode> = { lists: 'ok', movers: 'ok', trending: 'ok' }
let blurred = false
let started: string[] = []
const answering = jest.fn(async (url: string) => {
  const which = url.includes('/discover') ? 'lists' : url.includes('/trending') ? 'trending' : 'movers'
  started.push(`${blurred ? 'BLURRED ' : ''}${which}`)
  await new Promise((r) => setTimeout(r, 300))
  const m = mode[which]!
  if (m === 'hang') await new Promise(() => {})
  if (m === 'fail') return { headers: { get: () => null }, json: async () => ({}), ok: false, status: 500 }
  const good = which === 'lists' ? listsNow() : which === 'trending' ? { data: [POOL] } : [COIN]
  const body =
    m === 'partial' && which === 'lists'
      ? { ...listsNow(), jobs: 5, sdk: [{ id: 5 }] }
      : m === 'junk'
        ? which === 'lists'
          ? { jobs: 5, now: NOW, opportunities: [{}], sdk: null }
          : which === 'trending'
            ? { data: [{}] }
            : [{}]
        : good
  return {
    headers: { get: (h: string) => (h === 'x-cache' && m === 'stale' && which !== 'lists' ? 'STALE' : 'MISS') },
    json: async () => body,
    ok: true,
    status: 200,
  }
})
global.fetch = answering as unknown as typeof fetch

const { BriefFeatureDiscover } = require('@/features/brief/brief-feature-discover')

let seed = 1
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]!

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  jest.useFakeTimers()
  global.fetch = answering as unknown as typeof fetch
  qc = new QueryClient({ defaultOptions: { queries: { retry: 1 } } })
})
afterEach(() => {
  qc.clear()
  jest.useRealTimers()
})

const RUNS = Array.from({ length: Number(process.env.RUNS ?? 40) }, (_, i) => i)
test.each(RUNS)('random sequence %i: nothing leaves while behind another tab, and the screen recovers', async (run) => {
  {
    seed = 1000 + run
    blurred = false
    started = []
    for (const k of Object.keys(mode)) mode[k] = 'ok'
    const view = await render(wrap(<BriefFeatureDiscover />))
    const log: string[] = []
    const seen = new Set<string>()
    for (let step = 0; step < 14; step++) {
      const op = pick(['blur', 'focus', 'wait', 'wait', 'mode', 'mode', 'pull', 'retry', 'filter'])
      log.push(op)
      if (op === 'blur' && !blurred) {
        await act(async () => mockBlur!())
        blurred = true
        started.length = 0
      } else if (op === 'focus' && blurred) {
        blurred = false
        await act(async () => {
          mockBlur = mockFocus!() ?? undefined
        })
      } else if (op === 'pull' && !blurred) {
        await act(async () => {
          ;(
            screen.container.queryAll((e) => !!e.props.refreshControl)[0]!.props.refreshControl as any
          ).props.onRefresh()
        })
      } else if (op === 'retry' && !blurred) {
        for (const b of screen.queryAllByText('Try again')) await fireEvent.press(b)
      } else if (op === 'filter') {
        await fireEvent.press(screen.getByText(pick(['All', 'Tokens', 'Opportunities', 'Builders'])))
      } else if (op === 'mode') {
        const k = pick(['lists', 'movers', 'trending'])
        mode[k] = pick(['ok', 'ok', 'fail', 'stale', 'hang', 'junk', 'partial'])
        log.push(`${k}=${mode[k]}`)
      } else {
        const ms = pick([100, 1000, 4000, 16_000, 70_000, 200_000, 400_000])
        log.push(`${ms}`)
        await act(async () => {
          await jest.advanceTimersByTimeAsync(ms)
        })
      }
      await fireEvent.press(screen.getByText('All'))
      for (const row of ['A bounty', 'A job', 'Solana Kit 12.1.0', 'SHACK / SOL', 'Coin C']) {
        if (screen.queryByText(row)) seen.add(row)
        else if (seen.has(row)) throw new Error(`run ${run}: row ${row} vanished after ${log.join(' ')}`)
      }
      for (const t of [
        /^No open bounty/,
        /^No open Superteam project/,
        /^No new SDK version/,
        /^No trending pools/,
        /^No Solana coin traded/,
      ]) {
        if (screen.queryByText(t) && seen.size) throw new Error(`run ${run}: says ${t} after ${log.join(' ')}`)
      }
      for (const t of screen.queryAllByText(/left$|^Closed$/))
        if (String(t.props.children) !== '24 hours left')
          throw new Error(`run ${run}: a row is described as ${String(t.props.children)} after ${log.join(' ')}`)
      const leaked = started.filter((s) => s.startsWith('BLURRED'))
      if (leaked.length)
        throw new Error(`run ${run}: requests while behind another tab: ${leaked} after ${log.join(' ')}`)
    }
    // Everything healthy again, tab in front.
    for (const k of Object.keys(mode)) mode[k] = 'ok'
    if (blurred) {
      blurred = false
      await act(async () => {
        mockBlur = mockFocus!() ?? undefined
      })
    }
    // A poll plus a retry plus the slowest read (hang: 15 s) is under 7 minutes.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(7 * 60_000)
    })
    const why = `run ${run}: ${log.join(' ')}`
    expect({ why, loading: screen.queryAllByLabelText(/^Loading/).length }).toEqual({ why, loading: 0 })
    expect({
      why,
      rows: [
        !!screen.queryByText('A bounty'),
        !!screen.queryByText('A job'),
        !!screen.queryByText('Solana Kit 12.1.0'),
        !!screen.queryByText('SHACK / SOL'),
        !!screen.queryByText('Coin C'),
      ],
    }).toEqual({ why, rows: [true, true, true, true, true] })
    view.unmount()
  }
})
