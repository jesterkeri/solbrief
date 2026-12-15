import { useQuery } from '@tanstack/react-query'

import { API_URL } from './brief-api'
import { STARTER_TOKENS } from './profile'

export type TokenPrice = { change24h: number | null; updatedAt: string; usd: number }
export type Prices = Record<string, TokenPrice>

// One request for every token the backend watches, so all phones share its one cached answer and the server
// is not told which of them this person follows.
const PRICES_PATH = `/coingecko/price?ids=${STARTER_TOKENS.map((t) => t.coingeckoId).join(',')}`

const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

// CoinGecko's /simple/price answer, keyed by our symbols. A token with no usable price, or a price with
// no time, is left out, and the screen says so; nothing is filled in.
export function parsePrices(body: unknown, now = Date.now()): Prices {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new Error('The prices from the server were not in the expected shape.')
  }
  const out: Prices = {}
  for (const t of STARTER_TOKENS) {
    const r = (body as Record<string, Record<string, unknown> | null | undefined>)[t.coingeckoId]
    const usd = fin(r?.usd)
    const at = new Date((fin(r?.last_updated_at) ?? NaN) * 1000)
    if (usd === null || usd <= 0 || Number.isNaN(at.getTime())) continue
    // A time far ahead is unreadable. A day of room, so a phone with a slow clock still gets its prices.
    if (at.getTime() > now + 86_400_000) continue
    const move = fin(r?.usd_24h_change)
    out[t.symbol] = {
      // Nothing can fall more than 100%; the collector skips such a move too.
      change24h: move !== null && move < -100 ? null : move,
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
      const res = await fetch(`${API_URL}${PRICES_PATH}`)
      if (!res.ok) throw new Error(`The server answered ${res.status} for the prices.`)
      return parsePrices(await res.json())
    },
    queryKey: ['prices'],
    // The backend asks CoinGecko at most once a minute.
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
