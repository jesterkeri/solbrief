import { useQuery } from '@tanstack/react-query'

import { API_URL, getJson, NotFound, NotOnPlan } from '@/features/brief/data/brief-api'

import {
  parseChart,
  parseHolderChart,
  parseHolders,
  parseInfo,
  parseMarket,
  parseSearch,
  type Candle,
  type Holder,
  type HolderPoint,
  type TokenHit,
  type TokenInfo,
  type TokenMarket,
  seenText,
} from './token-report'

const NO_BACKEND = 'This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot check tokens.'

// Same rules as the backend (backend/src/proxy.ts isSolanaAddress, searchQuery), so the phone never sends what it would
// refuse. The backend checks again; this only saves a request.
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
// Base58 that decodes to exactly 32 bytes, as the backend checks: a long word made of base58 letters is not one.
export function looksLikeAddress(raw: string): boolean {
  const s = raw.trim()
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false
  let n = 0n
  for (const ch of s) n = n * 58n + BigInt(B58.indexOf(ch))
  let bytes = 0
  for (; n > 0n; n >>= 8n) bytes++
  for (const ch of s) {
    if (ch !== '1') break
    bytes++
  }
  return bytes === 32
}
// A name or symbol to search: any name a token can have, with an apostrophe, an ampersand or an emoji (adversary r11).
// Invisible characters (controls, zero-width and bidi marks, lone surrogates) are dropped, letters given one spelling
// (NFC), spaces collapsed, leading $ signs dropped,
// letters lower-cased, and a name longer than MAX_QUERY_CHARS is searched by its start. Refused only when under 2
// characters are left, or nothing but ASCII punctuation. It travels as one encoded query value, never as URL syntax.
export const MAX_QUERY_CHARS = 64
export function searchText(raw: string): string | null {
  const t = seenText(raw)
  if (looksLikeAddress(t)) return t
  // Every leading "$" goes, with any space after it, the same rule as the Worker's searchQuery, so the Worker gets back
  // the same text from what is sent (adversary r17).
  const q = [...t.replace(/^[$\s]+/, '').toLowerCase()].slice(0, MAX_QUERY_CHARS).join('').trim()
  return [...q].length >= 2 && !/^[\s!-/:-@[-`{-~]*$/.test(q) ? q : null
}

export function useTokenSearch(query: string | null) {
  return useQuery({
    enabled: !!query,
    queryFn: async (): Promise<TokenHit[]> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      const { body } = await getJson(`/coingecko/search?query=${encodeURIComponent(query!)}`, 'the search')
      return parseSearch(body, query!)
    },
    queryKey: ['token-search', query],
    retry: false,
    staleTime: 5 * 60_000,
  })
}

// How far the phone's clock is from the Worker's, from the Date header of the last answer: ages and "now" are counted
// on the Worker's clock, so a phone set days ahead never makes a new pool look old (adversary r20). The prices feature
// does the same.
let skewMs = 0
function noteServerDate(res: { headers?: { get?: (name: string) => string | null } }) {
  const server = Date.parse(res.headers?.get?.('date') ?? '')
  if (Number.isFinite(server)) skewMs = server - Date.now()
}
// A time read on the phone's clock (such as a query's dataUpdatedAt), on the Worker's.
export const serverTime = (phoneMs: number) => phoneMs + skewMs
const read = async (path: string, what: string) => {
  const r = await getJson(path, what)
  noteServerDate(r.res)
  return r
}

// A market answer the Worker could not refresh and served from its saved copy (X-Cache: STALE) carries the time that
// copy was read (X-Read-At, in seconds), so it is never shown as a fresh read (Codex token r1, 8).
export type MarketRead = TokenMarket & { staleAt?: number }
const STALE_NO_TIME =
  'CoinGecko could not be reached just now, and the saved figures for this token have no time, so they are not shown.'

// The market answer is required; without it there is nothing to check. Null when CoinGecko has no such token.
export function useTokenMarket(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<MarketRead | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body, res } = await read(`/coingecko/token?address=${encodeURIComponent(address!)}`, 'this token')
        const m = parseMarket(body, address!)
        if (res.headers?.get?.('x-cache') !== 'STALE') return m
        const at = Number(res.headers.get('x-read-at'))
        if (!Number.isInteger(at) || at <= 0) throw new Error(STALE_NO_TIME)
        // Never later than now on the Worker's clock.
        return { ...m, staleAt: Math.min(at * 1000, serverTime(Date.now())) }
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-market', address],
    retry: false,
    staleTime: 60_000,
  })
}

// Safety details come from a second answer. If only this one fails, the screen still shows the market and says which
// checks are missing.
export function useTokenInfo(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<TokenInfo | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body } = await read(
          `/coingecko/tokeninfo?address=${encodeURIComponent(address!)}`,
          'the safety details',
        )
        return parseInfo(body, address!)
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-info', address],
    retry: false,
    staleTime: 15 * 60_000,
  })
}

// The analytics: null when CoinGecko has nothing for this token, 'not-on-plan' when the backend's plan leaves it out.
type Answer<T> = T | null | 'not-on-plan'
async function lookup<T>(path: string, what: string, parse: (body: unknown) => T): Promise<Answer<T>> {
  if (!API_URL) throw new Error(NO_BACKEND)
  try {
    return parse((await read(path, what)).body)
  } catch (e) {
    if (e instanceof NotFound) return null
    if (e instanceof NotOnPlan) return 'not-on-plan'
    throw e
  }
}
const q = encodeURIComponent

// 7 days of 4 h candles from the token's biggest pool, priced in the token itself.
export function useTokenChart(pool: string | null, address: string) {
  return useQuery({
    enabled: !!pool,
    queryFn: (): Promise<Answer<Candle[]>> =>
      lookup(`/coingecko/chart?pool=${q(pool!)}&token=${q(address)}`, 'the price history', (b) =>
        parseChart(b, address),
      ),
    queryKey: ['token-chart', pool, address],
    retry: false,
    staleTime: 15 * 60_000,
  })
}

export function useTopHolders(address: string) {
  return useQuery({
    queryFn: (): Promise<Answer<{ holders: Holder[]; updatedAt: string | null }>> =>
      lookup(`/coingecko/holders?address=${q(address)}`, 'the top holders', (b) => parseHolders(b, address)),
    queryKey: ['token-holders', address],
    retry: false,
    staleTime: 15 * 60_000,
  })
}

export function useHolderChart(address: string) {
  return useQuery({
    queryFn: (): Promise<Answer<HolderPoint[]>> =>
      lookup(`/coingecko/holderchart?address=${q(address)}`, 'the holder history', (b) => parseHolderChart(b, address)),
    queryKey: ['token-holderchart', address],
    retry: false,
    staleTime: 60 * 60_000,
  })
}
