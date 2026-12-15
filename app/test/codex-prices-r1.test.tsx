/// <reference types="jest" />
// Codex prices r1, findings 2 and 3: a price grows old on screen while no request finishes, and a reading with
// a time still to come is never shown. The server's clock judges, so a phone with a wrong clock is not misled.
import { act, render, screen } from '@testing-library/react-native'
import { AppState } from 'react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { parsePrices } = require('@/features/brief/data/prices-api')
const { TokenPrices } = require('@/features/brief/ui/token-prices')

const T0 = Date.parse('2026-12-15T12:00:00Z')
const bonk = (at: number) => ({ bonk: { last_updated_at: at / 1000, usd: 0.00000179, usd_24h_change: 1.5 } })
const HOUR = 3_600_000

describe('with the clock held', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: T0 })
  })
  afterEach(() => {
    jest.restoreAllMocks()
    jest.useRealTimers()
  })
  const query = (data: unknown) => ({
    data,
    dataUpdatedAt: T0,
    error: null,
    errorUpdatedAt: 0,
    isPending: false,
    refetch: jest.fn(),
  })

  test('a fresh price is said to be old after an hour with no finished request', async () => {
    await render(<TokenPrices prices={query(parsePrices(bonk(T0 - 60_000), T0))} tokens={['BONK']} />)
    expect(screen.queryByText(/over an hour old/)).toBeNull()
    await act(async () => jest.advanceTimersByTime(58 * 60_000))
    expect(screen.queryByText(/over an hour old/)).toBeNull()
    await act(async () => jest.advanceTimersByTime(2 * 60_000))
    expect(screen.getByText(/over an hour old/)).toBeTruthy()
  })

  test('it says so at once when the app comes back to the front', async () => {
    const heard: ((s: string) => void)[] = []
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, f) => {
      heard.push(f as (s: string) => void)
      return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>
    })
    await render(<TokenPrices prices={query(parsePrices(bonk(T0 - 60_000), T0))} tokens={['BONK']} />)
    jest.setSystemTime(T0 + 3 * HOUR)
    expect(screen.queryByText(/over an hour old/)).toBeNull()
    await act(async () => heard.forEach((f) => f('active')))
    expect(screen.getByText(/over an hour old/)).toBeTruthy()
  })

  test('a phone clock two hours slow still sees an old reading as old, and a fresh one as fresh', async () => {
    const phone = T0
    const server = T0 + 2 * HOUR
    const s = await render(
      <TokenPrices
        prices={query(parsePrices(bonk(server - 60_000), server, { mono: performance.now(), wall: phone }))}
        tokens={['BONK']}
      />,
    )
    expect(screen.queryByText('No price right now')).toBeNull()
    expect(screen.queryByText(/over an hour old/)).toBeNull()
    await s.rerender(
      <TokenPrices
        prices={query(parsePrices(bonk(server - 2 * HOUR), server, { mono: performance.now(), wall: phone }))}
        tokens={['BONK']}
      />,
    )
    expect(screen.getByText(/over an hour old/)).toBeTruthy()
  })
})

test('a reading 23 hours ahead of the server is not shown; a minute ahead is', () => {
  expect(parsePrices(bonk(T0 + 23 * HOUR), T0).BONK).toBeUndefined()
  expect(parsePrices(bonk(T0 + 60_000), T0).BONK).toBeDefined()
})
