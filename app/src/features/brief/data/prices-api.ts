import { useQuery } from '@tanstack/react-query'

import { API_URL, getJson } from './brief-api'
import { STARTER_TOKENS } from './profile'

// How old a reading is now is counted from its age by the server's clock when the prices were asked for (`ageThen`)
// and the time since (`then`), never from the phone's date, which can be wrong or change.
export type TokenPrice = { ageThen: number; change24h: number | null; then: Clock; updatedAt: string; usd: number }
export type Prices = Record<string, TokenPrice>

// One request for every token the backend watches, so all phones share its one cached answer and the server
// is not told which of them this person follows.
const PRICES_PATH = `/coingecko/price?ids=${STARTER_TOKENS.map((t) => t.coingeckoId).join(',')}`

// The phone's date, and a clock nobody can set but which can stop while the phone sleeps.
export type Clock = { mono: number; wall: number }
export const clock = (): Clock => ({ mono: performance.now(), wall: Date.now() })

// The larger of the two times passed. A date set back by more than this shows as less time than the other clock
// counted; then the corrected date is compared with the reading's own time too.
const SET_BACK_MS = 120_000
export function ageOf(p: TokenPrice, now: Clock): number {
  const mono = now.mono - p.then.mono
  const wall = now.wall - p.then.wall
  const age = p.ageThen + Math.max(mono, wall)
  return wall < mono - SET_BACK_MS ? Math.max(age, now.wall - Date.parse(p.updatedAt)) : age
}

const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// A reading this far ahead of the server's clock has a wrong time (the collector's limit too).
const AHEAD_MS = 300_000

// CoinGecko's /simple/price answer, keyed by our symbols. A token with no usable price, or a price with
// no time or a time still to come, is left out, and the screen says so; nothing is filled in.
// `serverNow` is the server's clock when it answered and `then` this phone's when it asked, so a wrong phone clock
// changes nothing and an answer that took long to arrive counts as that much older (Codex prices r2 F2).
export function parsePrices(body: unknown, serverNow = Date.now(), then: Clock = clock()): Prices {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('The prices from the server were not in the expected shape.')
  }
  const out: Prices = {}
  for (const t of STARTER_TOKENS) {
    const r = (body as Record<string, Record<string, unknown> | null | undefined>)[t.coingeckoId]
    const usd = fin(r?.usd)
    const at = new Date((fin(r?.last_updated_at) ?? NaN) * 1000)
    if (usd === null || usd <= 0 || Number.isNaN(at.getTime()) || at.getTime() > serverNow + AHEAD_MS) continue
    const move = fin(r?.usd_24h_change)
    out[t.symbol] = {
      ageThen: serverNow - at.getTime(),
      // Nothing can fall more than 100%; the collector skips such a move too.
      change24h: move !== null && move < -100 ? null : move,
      then,
      updatedAt: at.toISOString(),
      usd,
    }
  }
  return out
}

export function usePrices(enabled: boolean) {
  return useQuery({
    enabled,
    queryFn: async () => {
      if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it has no prices.')
      const then = clock()
      const { body, res } = await getJson(PRICES_PATH, 'the prices')
      const serverNow = Date.parse(res.headers?.get('date') ?? '')
      return parsePrices(body, Number.isNaN(serverNow) ? Date.now() : serverNow, then)
    },
    queryKey: ['prices'],
    // The backend asks CoinGecko at most once a minute.
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
