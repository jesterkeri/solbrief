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
// Invisible characters (controls, zero-width marks, lone surrogates) are dropped, spaces collapsed, a leading $ dropped,
// letters lower-cased, and a name longer than MAX_QUERY_CHARS is searched by its start. Refused only when under 2
// characters are left, or nothing but ASCII punctuation. It travels as one encoded query value, never as URL syntax.
export const MAX_QUERY_CHARS = 64
const visible = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0
  return !(
    c < 0x20 ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0xad ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x2064) ||
    c === 0xfeff ||
    (c >= 0xd800 && c <= 0xdfff)
  )
}
export function searchText(raw: string): string | null {
  const t = [...raw].filter(visible).join('').trim().replace(/\s+/g, ' ')
  if (looksLikeAddress(t)) return t
  const q = [...t.replace(/^\$/, '').toLowerCase()].slice(0, MAX_QUERY_CHARS).join('').trim()
  return [...q].length >= 2 && !/^[\s!-/:-@[-`{-~]*$/.test(q) ? q : null
}

export function useTokenSearch(query: string | null) {
  return useQuery({
    enabled: !!query,
    queryFn: async (): Promise<TokenHit[]> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      const { body } = await getJson(`/coingecko/search?query=${encodeURIComponent(query!)}`, 'the search')
      return parseSearch(body)
    },
    queryKey: ['token-search', query],
    retry: false,
    staleTime: 5 * 60_000,
  })
}

// The market answer is required; without it there is nothing to check. Null when CoinGecko has no such token.
export function useTokenMarket(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<TokenMarket | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body } = await getJson(`/coingecko/token?address=${encodeURIComponent(address!)}`, 'this token')
        return parseMarket(body, address!)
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
        const { body } = await getJson(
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
    return parse((await getJson(path, what)).body)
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
