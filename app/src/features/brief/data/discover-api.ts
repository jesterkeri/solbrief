import { useQuery, useQueryClient } from '@tanstack/react-query'

import { API_URL, getJson } from './brief-api'
import { parseBrief, type BriefEvent } from './brief-types'

// The Discover tab's four feeds, each its own request so one failing never blanks the others. All come from our own
// backend: /discover is what it stored (Superteam listings, SDK majors), the other two are CoinGecko through its proxy.

// A list that is not a list is null: that section shows an error and the other two still show (adversary r3).
// `unreadable` names the lists that came back unreadable this time; on a refresh, their rows from before are kept
// in place of null, so the section says it could not update instead of dropping what it showed (adversary r4).
export type DiscoverListKey = 'jobs' | 'opportunities' | 'sdk'
export type DiscoverLists = {
  jobs: BriefEvent[] | null
  unreadable: DiscoverListKey[]
  now: string
  opportunities: BriefEvent[] | null
  sdk: BriefEvent[] | null
}
export type TrendingPool = {
  change24h: number | null
  id: string
  liquidityUsd: number | null
  name: string
  priceUsd: number | null
  volume24hUsd: number | null
}
export type Mover = {
  change24h: number
  id: string
  name: string
  priceUsd: number
  symbol: string
  volume24hUsd: number
}
export type Movers = { gainers: Mover[]; losers: Mover[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
// CoinGecko sends onchain numbers as decimal strings and market numbers as numbers; only a finite decimal counts
// ("0x10" or "1e999" is not a figure it sends).
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()) ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
// An amount of money cannot be below zero; one that is, is shown as missing (adversary r1).
const amount = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 ? n : null
}

export const TRENDING_SHOWN = 6
export const MOVERS_SHOWN = 5
// A coin that traded less than this in 24 hours is not a "mover": its price is mostly noise.
export const MIN_MOVER_VOLUME_USD = 100_000

// One list of stored events, read through the brief parser so a malformed item is dropped, not drawn half-filled.
function events(body: Record<string, unknown>, key: string, now: string): BriefEvent[] | null {
  const list = body[key]
  if (!Array.isArray(list)) return null
  const read = parseBrief({ items: list.map((event) => ({ event, reasons: [] })), now }).items.map((i) => i.event)
  // Items came back but none could be read: unreadable like a list that is not a list, never "nothing open"
  // (adversary r6).
  return list.length && !read.length ? null : read
}

export function parseDiscover(body: unknown): DiscoverLists {
  if (!isObj(body) || typeof body.now !== 'string')
    throw new Error('The list from the server was not in the expected shape.')
  const out = {
    jobs: events(body, 'jobs', body.now),
    now: body.now,
    opportunities: events(body, 'opportunities', body.now),
    sdk: events(body, 'sdk', body.now),
  }
  const keys: DiscoverListKey[] = ['jobs', 'opportunities', 'sdk']
  return { ...out, unreadable: keys.filter((k) => out[k] === null) }
}

// A list that came back unreadable keeps the rows it had before, still marked unreadable.
export function keepShown(next: DiscoverLists, before: DiscoverLists | undefined): DiscoverLists {
  const out = { ...next }
  for (const k of next.unreadable) out[k] = before?.[k] ?? null
  return out
}

// CoinGecko's trending pools of Solana (onchain/networks/solana/trending_pools), in its own order.
export function parseTrending(body: unknown): TrendingPool[] {
  if (!isObj(body) || !Array.isArray(body.data))
    throw new Error('The trending list from the server was not in the expected shape.')
  const out: TrendingPool[] = []
  const seen = new Set<string>()
  for (const row of body.data) {
    if (!isObj(row)) continue
    const a = isObj(row.attributes) ? row.attributes : null
    const name = typeof a?.name === 'string' ? a.name.trim() : ''
    const address = typeof a?.address === 'string' ? a.address : typeof row.id === 'string' ? row.id : ''
    if (!a || !name || !address || seen.has(address)) continue
    seen.add(address)
    const move = num(isObj(a.price_change_percentage) ? a.price_change_percentage.h24 : null)
    const price = num(a.base_token_price_usd)
    out.push({
      // Nothing can fall more than 100%, the same limit the price list applies.
      change24h: move !== null && move < -100 ? null : move,
      id: address,
      liquidityUsd: amount(a.reserve_in_usd),
      name,
      priceUsd: price !== null && price > 0 ? price : null,
      volume24hUsd: amount(isObj(a.volume_usd) ? a.volume_usd.h24 : null),
    })
    if (out.length === TRENDING_SHOWN) break
  }
  // Rows came back but none could be read: a failed read (the rows shown before stay), not "no trending pools"
  // (adversary r5). A list that is really empty stays empty.
  if (body.data.length && !out.length) throw new Error('The trending list from the server could not be read.')
  return out
}

// CoinGecko's /coins/markets for the Solana ecosystem: the biggest rises and falls of the last 24 hours among coins
// that traded at least MIN_MOVER_VOLUME_USD. Rises and falls are listed apart; a coin that did not move is in neither.
export function parseMovers(body: unknown): Movers {
  if (!Array.isArray(body)) throw new Error('The movers from the server were not in the expected shape.')
  const all: Mover[] = []
  const seen = new Set<string>()
  // Coins whose figures could be read, before the trading floor: none of them in a non-empty answer is a failed read,
  // not "no coin traded enough" (adversary r5).
  let readable = 0
  for (const c of body) {
    if (!isObj(c) || typeof c.id !== 'string' || seen.has(c.id)) continue
    const change = num(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h)
    const priceUsd = num(c.current_price)
    const volume = num(c.total_volume)
    const symbol = typeof c.symbol === 'string' ? c.symbol.trim().toUpperCase() : ''
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    if (
      change !== null &&
      change >= -100 &&
      priceUsd !== null &&
      priceUsd > 0 &&
      volume !== null &&
      volume >= 0 &&
      symbol &&
      name
    )
      readable++
    if (
      change === null ||
      change < -100 ||
      priceUsd === null ||
      priceUsd <= 0 ||
      volume === null ||
      volume < MIN_MOVER_VOLUME_USD
    )
      continue
    if (!symbol || !name) continue
    seen.add(c.id)
    all.push({ change24h: change, id: c.id, name, priceUsd, symbol, volume24hUsd: volume })
  }
  if (body.length && !readable) throw new Error('The movers from the server could not be read.')
  const gainers = all
    .filter((m) => m.change24h > 0)
    .sort((a, b) => b.change24h - a.change24h)
    .slice(0, MOVERS_SHOWN)
  const losers = all
    .filter((m) => m.change24h < 0)
    .sort((a, b) => a.change24h - b.change24h)
    .slice(0, MOVERS_SHOWN)
  return { gainers, losers }
}

function useFeed<T>(key: string, path: string, what: string, parse: (body: unknown) => T) {
  return useQuery({
    queryFn: async () => {
      if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it has no data.')
      return parse((await getJson(path, what)).body)
    },
    queryKey: ['discover', key],
    // The backend caches CoinGecko's two lists for five minutes, and its stored listings change when a collector runs.
    refetchInterval: 5 * 60_000,
    staleTime: 2.5 * 60_000,
  })
}

export function useDiscoverLists() {
  const qc = useQueryClient()
  return useFeed('lists', '/discover', 'the listings', (body) =>
    keepShown(parseDiscover(body), qc.getQueryData<DiscoverLists>(['discover', 'lists'])),
  )
}
export const useTrending = () => useFeed('trending', '/coingecko/trending', 'the trending list', parseTrending)
export const useMovers = () => useFeed('movers', '/coingecko/movers', 'the movers', parseMovers)
