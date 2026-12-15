/// <reference types="jest" />
// Codex prices r2 on the phone, F2, F3 and F8: an age that no clock change or late answer makes younger, a request
// that never answers ends with a way to retry, and the pull spinner stays until the prices are in too.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-linking', () => ({ openURL: async () => true }))
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() }, useFocusEffect: () => {} }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
const T0 = Date.parse('2026-12-15T12:00:00Z')
const MIN = 60_000
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
const bonk = (at: number) => ({ bonk: { last_updated_at: at / 1000, usd: 0.00000179, usd_24h_change: 1.5 } })
const reply = (body: unknown, at = T0) => ({
  headers: { get: () => new Date(at).toUTCString() },
  json: async () => body,
  ok: true,
  status: 200,
})
let priceAnswer: () => Promise<unknown>
global.fetch = jest.fn(async (url: string) =>
  url.includes('/coingecko/') ? priceAnswer() : reply(quiet),
) as unknown as typeof fetch

const { ageOf, parsePrices } = require('@/features/brief/data/prices-api')
const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')
const me = { ...EMPTY_PROFILE, done: true, tokens: ['BONK'], watch: { dev: false, market: true, work: false } }
const pass = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $profile.set(me)
  $replay.set(null)
})
afterEach(() => {
  qc.clear()
  jest.useRealTimers()
})

describe('F2: the age of a reading', () => {
  const then = { mono: 1000, wall: T0 + 120 * MIN }
  const p = parsePrices(bonk(T0 - MIN), T0, then).BONK

  test('counts the time that passed whatever the phone date says', () => {
    expect(ageOf(p, { mono: 1000 + 150 * MIN, wall: T0 + 150 * MIN })).toBe(151 * MIN)
    expect(ageOf(p, { mono: 1000, wall: then.wall + 70 * MIN })).toBe(71 * MIN)
    expect(ageOf(p, { mono: 1000 + 5 * MIN, wall: T0 + 90 * MIN })).toBe(91 * MIN)
  })

  // Codex prices r3 F1: an answer from the phone's own HTTP cache has an age nobody knows.
  test('is never read from the HTTP cache of the phone', async () => {
    priceAnswer = async () => reply(bonk(T0 - MIN))
    await render(wrap(<BriefFeatureFeed />))
    await pass(100)
    const asked = jest.mocked(global.fetch).mock.calls.filter(([url]) => String(url).includes('/coingecko/'))
    expect(asked.length).toBeGreaterThan(0)
    for (const [, init] of asked) expect(init?.headers).toEqual({ 'cache-control': 'no-cache' })
  })

  test('includes the time an answer took to arrive', async () => {
    let arrive = (_: unknown) => {}
    priceAnswer = () => new Promise((r) => (arrive = r))
    await render(wrap(<BriefFeatureFeed />))
    await pass(1000)
    // The phone sleeps two hours with the request open: its date moves on, its timers do not.
    jest.setSystemTime(T0 + 120 * MIN)
    arrive(reply(bonk(T0 - MIN)))
    await pass(100)
    expect(screen.getByText('$0.0000018')).toBeTruthy()
    expect(screen.getByText(/over an hour old/)).toBeTruthy()
  })
})

test('F3: a price request that never answers says so and offers Try again; an earlier price stays', async () => {
  priceAnswer = () => new Promise(() => {})
  await render(wrap(<BriefFeatureFeed />))
  await pass(1000)
  expect(screen.getByText('Loading...')).toBeTruthy()
  await pass(15_000)
  expect(screen.getByText('We could not load the prices.')).toBeTruthy()
  expect(screen.getByText('Try again')).toBeTruthy()

  priceAnswer = async () => reply(bonk(T0))
  await pass(60_000)
  expect(screen.getByText('$0.0000018')).toBeTruthy()
  priceAnswer = () => new Promise(() => {})
  await pass(80_000)
  expect(screen.getByText('$0.0000018')).toBeTruthy()
  expect(screen.getByText('We could not update the prices.')).toBeTruthy()
  expect(screen.getByText('These prices may be out of date.')).toBeTruthy()
})

test('F8: pulling down shows it is busy until the prices are in too', async () => {
  priceAnswer = async () => reply(bonk(T0))
  await render(wrap(<BriefFeatureFeed />))
  await pass(1000)
  let arrive = (_: unknown) => {}
  priceAnswer = () => new Promise((r) => (arrive = r))
  // The list hands its pull control to React Native as a prop.
  const control = () => screen.container.queryAll((e) => !!e.props.refreshControl)[0]!.props.refreshControl as any
  expect(control().props.refreshing).toBe(false)
  await act(async () => control().props.onRefresh())
  await pass(1000)
  expect(control().props.refreshing).toBe(true)
  arrive(reply(bonk(T0)))
  await pass(100)
  expect(control().props.refreshing).toBe(false)
})
