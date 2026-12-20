import { useQuery } from '@tanstack/react-query'

import { API_URL, getJson, NotFound, NotOnPlan } from '@/features/brief/data/brief-api'

import {
  carryHolderEvidence,
  parseChart,
  parseHolderChart,
  parseHolders,
  parseInfo,
  parseMarket,
  parseSearch,
  type Candle,
  type HolderList,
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
  // At least 2 letters or numbers, as the README says: "A!" is one (Codex token r2, 10).
  return (q.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2 ? q : null
}

export function useTokenSearch(query: string | null) {
  return useQuery({
    enabled: !!query,
    queryFn: async (): Promise<TokenHit[] & Saved> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      const { body, res } = await read(`/coingecko/search?query=${encodeURIComponent(query!)}`, 'the search')
      const at = savedAt(res)
      return withSaved(parseSearch(body, query!), at)
    },
    queryKey: ['token-search', query],
    retry: false,
    structuralSharing: false,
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

// An answer the Worker could not refresh and served from its saved copy (X-Cache: STALE) carries the time that copy
// was read (X-Read-At, in seconds), so it is never shown as a fresh read: the market (Codex token r1, 8) and every
// other route (adversary r29). The Worker serves one to a request that finds another refreshing that copy
// (backend/src/proxy.ts refresh()); the request that refreshes it gets the new answer or an error.
// Every answer also carries when the Worker read it from CoinGecko (X-Read-At), a saved copy it serves fresh (X-Cache:
// HIT) included: whether a 4-hour candle had closed is judged at that read, not when the phone got it (Codex token r3,
// 4).
export type Saved = { readAt?: number; staleAt?: number }
export type MarketRead = TokenMarket & Saved
const STALE_NO_TIME =
  'These figures could not be refreshed just now, and the saved copy has no time, so they are not shown.'
// The saved copy's read time on the Worker's clock (never later than now), undefined for a fresh answer.
function savedAt(res: { headers?: { get?: (name: string) => string | null } }): number | undefined {
  if (res.headers?.get?.('x-cache') !== 'STALE') return undefined
  const at = Number(res.headers.get?.('x-read-at'))
  if (!Number.isInteger(at) || at <= 0) throw new Error(STALE_NO_TIME)
  return Math.min(at * 1000, serverTime(Date.now()))
}
// When the Worker read this answer from CoinGecko, on its clock (never later than now); undefined when it did not say.
function readAtOf(res: { headers?: { get?: (name: string) => string | null } }): number | undefined {
  const at = Number(res.headers?.get?.('x-read-at'))
  return Number.isInteger(at) && at > 0 ? Math.min(at * 1000, serverTime(Date.now())) : undefined
}
// The time a section's figures are from, as the screen writes it.
export const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
// A read time travels on the answer itself, so React Query must not swap the answer for an equal-looking earlier one
// (its structural sharing compares array items only).
const withSaved = <T extends object>(v: T, at: number | undefined): T & Saved =>
  at === undefined ? v : Object.assign(v, { staleAt: at })

// The market answer is required; without it there is nothing to check. Null when CoinGecko has no such token.
export function useTokenMarket(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<MarketRead | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body, res } = await read(`/coingecko/token?address=${encodeURIComponent(address!)}`, 'this token')
        const at = savedAt(res)
        // A copy the Worker served from its cache (HIT) is dated by its read, not by when the phone got it (adversary
        // r42).
        const v = withSaved(parseMarket(body, address!), at)
        const readAt = readAtOf(res)
        return readAt === undefined ? v : Object.assign(v, { readAt })
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-market', address],
    retry: false,
    structuralSharing: false,
    staleTime: 60_000,
  })
}

// Safety details come from a second answer. If only this one fails, the screen still shows the market and says which
// checks are missing.
export function useTokenInfo(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<(TokenInfo & Saved) | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body, res } = await read(
          `/coingecko/tokeninfo?address=${encodeURIComponent(address!)}`,
          'the safety details',
        )
        const at = savedAt(res)
        return withSaved(parseInfo(body, address!), at)
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-info', address],
    retry: false,
    structuralSharing: false,
    staleTime: 15 * 60_000,
  })
}

// The analytics: null when CoinGecko has nothing for this token, 'not-on-plan' when the backend's plan leaves it out.
type Answer<T> = (T & Saved) | null | 'not-on-plan'
async function lookup<T extends object>(path: string, what: string, parse: (body: unknown) => T): Promise<Answer<T>> {
  if (!API_URL) throw new Error(NO_BACKEND)
  try {
    const { body, res } = await read(path, what)
    const at = savedAt(res)
    const v = withSaved(parse(body), at)
    const readAt = readAtOf(res)
    return readAt === undefined ? v : Object.assign(v, { readAt })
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
    structuralSharing: false,
    staleTime: 15 * 60_000,
  })
}

export function useTopHolders(address: string) {
  return useQuery({
    // CoinGecko having no list for the token (404) is an empty list: it shows the same, gives nothing to compare, and
    // keeps the earlier list's evidence like any incomplete answer (Codex token r6, 3).
    queryFn: async (): Promise<Answer<HolderList>> =>
      (await lookup(`/coingecko/holders?address=${q(address)}`, 'the top holders', (b) =>
        parseHolders(b, address),
      )) ?? {
        holders: [],
        updatedAt: null,
      },
    queryKey: ['token-holders', address],
    retry: false,
    // An answer with no wallets or no shares keeps the evidence of the one before it (Codex token r5, 2).
    structuralSharing: (earlier: unknown, next: unknown) => carryHolderEvidence(earlier, next),
    staleTime: 15 * 60_000,
  })
}

export function useHolderChart(address: string) {
  return useQuery({
    queryFn: (): Promise<Answer<HolderPoint[]>> =>
      lookup(`/coingecko/holderchart?address=${q(address)}`, 'the holder history', (b) => parseHolderChart(b, address)),
    queryKey: ['token-holderchart', address],
    retry: false,
    structuralSharing: false,
    staleTime: 60 * 60_000,
  })
}
