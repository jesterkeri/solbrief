import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { API_URL, getJson } from './brief-api'
import { parseBrief, type BriefEvent } from './brief-types'
import { httpsLink } from './https-link'
import { looksLikeAddress } from '@/features/token/data/token-api'

// The Discover tab's five sections come from three requests, all to our own backend: /discover is what it stored
// (opportunities, jobs and SDK releases, each list read on its own there, so one failing list is null and the other
// two still come back), and trending and movers are CoinGecko through its proxy. One failing request never blanks
// the sections of the other two (Codex discover r1 F12 corrected this note).

// A list that is not a list is null: that section shows an error and the other two still show (adversary r3).
// `unreadable` names the lists that came back unreadable this time; on a refresh, their rows from before are kept
// in place of null, so the section says it could not update instead of dropping what it showed (adversary r4).
export type DiscoverListKey = 'jobs' | 'opportunities' | 'sdk'
// `asOf` is the server time each list was read at: a list kept from before keeps its own time, so its rows are
// described as they were then, not against a newer clock (Codex discover r1 F10).
// `partial` names the lists that left out a row of theirs that could not be read, here or by the Worker: coming back to
// the tab reads them again, so the row shows once it is mended (Codex discover r4, 2).
export type DiscoverLists = {
  asOf: Record<DiscoverListKey, string>
  jobs: BriefEvent[] | null
  partial: DiscoverListKey[]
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
  // The pool's base token (the first name in "SAKURA / SOL"), the token a tap on the row checks; null when CoinGecko
  // gives none that is a Solana address, and then the row cannot be tapped.
  token: string | null
  volume24hUsd: number | null
}
export type Mover = {
  change24h: number
  id: string
  name: string
  // Shown when CoinGecko gives one; ranking needs only the move and the volume (Codex discover r1 F7).
  priceUsd: number | null
  symbol: string
  volume24hUsd: number
}
// `ranked`: how many coins traded enough to rank, so an empty list can say why it is empty (Codex discover r4, 9).
export type Movers = { gainers: Mover[]; losers: Mover[]; ranked: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
// CoinGecko sends onchain numbers as decimal strings and market numbers as numbers; only a finite decimal counts
// ("0x10" or "1e999" is not a figure it sends).
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()) ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}
// An amount of money cannot be below zero; one that is, is shown as missing (adversary r1). That includes a tiny
// negative that rounds to -0 ("-1e-400"), never shown as $0 (Codex discover r2 N9).
const amount = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 && !Object.is(n, -0) ? n : null
}

export const TRENDING_SHOWN = 6
export const MOVERS_SHOWN = 5
// A coin that traded less than this in 24 hours is not a "mover": its price is mostly noise.
export const MIN_MOVER_VOLUME_USD = 100_000

// Where each list's rows come from. A row that does not say so is dropped: the brief parser would call a row with no
// source "found on the web" (Codex discover r1 F5).
const SOURCES: Record<DiscoverListKey, readonly string[]> = {
  jobs: ['superteam'],
  opportunities: ['superteam', 'web'],
  sdk: ['npm'],
}

const filled = (v: string | undefined) => v !== undefined && v.trim() !== ''
const time = (v: string | undefined) => (v === undefined ? NaN : Date.parse(v))

// What the Worker checks before listing a row, checked again here, so a row the screens could not describe is never
// drawn (Codex discover r3, 6 to 8): a deadline JavaScript can read; a release with a publish time it can read, no
// later than the list's own time; a listing with a title (adversary discover r16), and a web find also with its https
// link and the page's words for the deadline.
function listable(e: BriefEvent, now: string): boolean {
  if (e.deadline !== undefined && !Number.isFinite(time(e.deadline))) return false
  if (e.type === 'sdk_major') {
    const published = time(e.evidence.publishedAt)
    const { major, version } = e.evidence
    // Three whole numbers, the first the major, a whole number (Codex discover r4, 5).
    const exact =
      Number.isInteger(major) &&
      version !== undefined &&
      /^\d+\.\d+\.\d+$/.test(version) &&
      version.startsWith(`${major}.`)
    return exact && Number.isFinite(published) && published <= time(now)
  }
  if (!filled(e.evidence.title)) return false
  // A link with a host, which the event page can open (Codex discover r4, 3; r5, 1).
  if (e.evidence.source === 'web') return httpsLink(e.evidence.url) && filled(e.evidence.deadlineQuote)
  return true
}

// One list of stored events, read through the brief parser so a malformed item is dropped, not drawn half-filled.
// `dropped`: some item came back that could not be read.
function events(
  body: Record<string, unknown>,
  key: DiscoverListKey,
  now: string,
): { dropped: boolean; read: BriefEvent[] | null } {
  const list = body[key]
  if (!Array.isArray(list)) return { dropped: false, read: null }
  const sourced = list.map((event) =>
    isObj(event) && isObj(event.evidence) && SOURCES[key].includes(event.evidence.source as string) ? event : null,
  )
  const read = parseBrief({ items: sourced.map((event) => ({ event, reasons: [] })), now })
    .items.map((i) => i.event)
    .filter((e) => listable(e, now))
  // Items came back but none could be read: unreadable like a list that is not a list, never "nothing open"
  // (adversary r6).
  return list.length && !read.length ? { dropped: false, read: null } : { dropped: read.length < list.length, read }
}

export function parseDiscover(body: unknown): DiscoverLists {
  if (!isObj(body) || typeof body.now !== 'string')
    throw new Error('The list from the server was not in the expected shape.')
  const keys: DiscoverListKey[] = ['jobs', 'opportunities', 'sdk']
  const got = {
    jobs: events(body, 'jobs', body.now),
    opportunities: events(body, 'opportunities', body.now),
    sdk: events(body, 'sdk', body.now),
  }
  const out = { jobs: got.jobs.read, now: body.now, opportunities: got.opportunities.read, sdk: got.sdk.read }
  const said = Array.isArray(body.partial) ? body.partial : []
  return {
    ...out,
    asOf: { jobs: body.now, opportunities: body.now, sdk: body.now },
    partial: keys.filter((k) => out[k] !== null && (got[k].dropped || said.includes(k))),
    unreadable: keys.filter((k) => out[k] === null),
  }
}

// A list that came back unreadable keeps the rows it had before, still marked unreadable, and the time they were read.
export function keepShown(next: DiscoverLists, before: DiscoverLists | undefined): DiscoverLists {
  const out = { ...next, asOf: { ...next.asOf } }
  for (const k of next.unreadable) {
    out[k] = before?.[k] ?? null
    if (before?.[k]) out.asOf[k] = before.asOf[k]
  }
  return out
}

// A trending row's pool address: its address attribute and its resource id less "solana_", trimmed; the one given
// when only one is, '' when neither is or they disagree. An id without that prefix names no Solana pool.
export function poolAddress(row: Record<string, unknown>): string {
  const a = isObj(row.attributes) ? row.attributes : null
  const own = typeof a?.address === 'string' ? a.address.trim() : ''
  const id = typeof row.id === 'string' ? row.id.trim() : ''
  const fromId = id.startsWith('solana_') ? id.slice('solana_'.length) : ''
  return own && fromId && own !== fromId ? '' : own || fromId
}

// A trending row's base token address, from its relationship "base_token": {"data": {"id": "solana_<address>",
// "type": "token"}}, trimmed; null when it is missing, not a token, not on Solana or not a Solana address.
export function baseTokenAddress(row: Record<string, unknown>): string | null {
  const rel = isObj(row.relationships) ? row.relationships : null
  const base = isObj(rel?.base_token) && isObj(rel.base_token.data) ? rel.base_token.data : null
  if (!base || base.type !== 'token' || typeof base.id !== 'string') return null
  const id = base.id.trim()
  const address = id.startsWith('solana_') ? id.slice('solana_'.length).trim() : ''
  return looksLikeAddress(address) ? address : null
}

// A market read that answered but dropped a row it could not read, by feed key. Coming back to the tab reads it again
// at once, as for a stored list with an unreadable part; a row left out on purpose (the same pool or coin twice, a
// coin under the trading floor) is ranking, not a failed read (Codex discover r5, 5). Set by the last successful read.
const partlyRead = new Map<string, boolean>()

// CoinGecko's trending pools of Solana (onchain/networks/solana/trending_pools), in its own order.
export function parseTrending(body: unknown): TrendingPool[] {
  return readTrending(body).pools
}
function readTrending(body: unknown): { pools: TrendingPool[]; partial: boolean } {
  if (!isObj(body) || !Array.isArray(body.data))
    throw new Error('The trending list from the server was not in the expected shape.')
  const out: TrendingPool[] = []
  const seen = new Set<string>()
  let partial = false
  for (const row of body.data) {
    if (!isObj(row)) {
      partial = true
      continue
    }
    const a = isObj(row.attributes) ? row.attributes : null
    const name = typeof a?.name === 'string' ? a.name.trim() : ''
    // One pool is one address, whether a row gives it as its address or as its resource id ("solana_<address>"),
    // compared trimmed (Codex discover r1 F9). A row whose two disagree names no one pool, so it is left out
    // (Codex discover r2 N7). The proxy's readability test (backend/src/proxy.ts READABLE) follows the same rule.
    const address = poolAddress(row)
    if (!a || !name || !address) {
      partial = true
      continue
    }
    if (seen.has(address)) continue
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
      token: baseTokenAddress(row),
      volume24hUsd: amount(isObj(a.volume_usd) ? a.volume_usd.h24 : null),
    })
    if (out.length === TRENDING_SHOWN) break
  }
  // Rows came back but none could be read: a failed read (the rows shown before stay), not "no trending pools"
  // (adversary r5). A list that is really empty stays empty.
  if (body.data.length && !out.length) throw new Error('The trending list from the server could not be read.')
  return { partial, pools: out }
}

// CoinGecko's /coins/markets for the Solana ecosystem: the biggest rises and falls of the last 24 hours among coins
// that traded at least MIN_MOVER_VOLUME_USD. Rises and falls are listed apart; a coin that did not move is in neither.
export function parseMovers(body: unknown): Movers {
  return readMovers(body).movers
}
function readMovers(body: unknown): { movers: Movers; partial: boolean } {
  if (!Array.isArray(body)) throw new Error('The movers from the server were not in the expected shape.')
  const all: Mover[] = []
  const seen = new Set<string>()
  // Coins whose figures could be read, before the trading floor: none of them in a non-empty answer is a failed read,
  // not "no coin traded enough" (adversary r5).
  let readable = 0
  let partial = false
  for (const c of body) {
    // One coin is one CoinGecko id, compared trimmed and in lower case (its ids are lower case); a blank id names no
    // coin. The same id is what ranks and what finds the coin's own name and logo (Codex discover r3, 9).
    const id = isObj(c) && typeof c.id === 'string' ? c.id.trim().toLowerCase() : ''
    if (!isObj(c) || !id) {
      partial = true
      continue
    }
    if (seen.has(id)) continue
    const change = num(c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h)
    const given = num(c.current_price)
    const priceUsd = given !== null && given > 0 ? given : null
    const volume = num(c.total_volume)
    const symbol = typeof c.symbol === 'string' ? c.symbol.trim().toUpperCase() : ''
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    // -0 is a negative amount too small for a number, not a volume (Codex discover r4, 7).
    const traded = volume !== null && volume >= 0 && !Object.is(volume, -0)
    if (change !== null && change >= -100 && traded && symbol && name) readable++
    else partial = true
    if (change === null || change < -100 || !traded || volume! < MIN_MOVER_VOLUME_USD) continue
    if (!symbol || !name) continue
    seen.add(id)
    all.push({ change24h: change, id, name, priceUsd, symbol, volume24hUsd: volume! })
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
  return { movers: { gainers, losers, ranked: all.length }, partial }
}

// The proxy answers STALE when another request is fetching CoinGecko's newer figures and its last answer ran out a
// moment ago. That is not a current answer, so the read is tried again shortly, by when the newer answer is stored
// (an upstream call takes at most 8 s). Still stale after that: an error, and rows shown before stay with "could not
// update" (Codex discover r1 F6).
export const STALE_TRIES = 4
export const STALE_WAIT_MS = 3000

// Waits ms, or less if the read is cancelled.
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const t = setTimeout(done, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), done()), { once: true })
  })

// A list read this long ago is due again.
const FRESH_MS = 2.5 * 60_000

// `active`: the screen is the one in front. A tab left open behind another does not keep polling (Codex discover r2 N10),
// and a read still going when it goes behind is cancelled, so its STALE tries stop too (adversary discover r11). A
// cancelled read puts the list back as it was. Coming back to the tab reads a list again at once when it has none yet,
// its last read failed, or it is due (adversary discover r12): the 5-minute timer alone would leave a spinner or old
// rows for up to 5 minutes.
// A read that answered but left one of its lists unreadable (`partFailed`) is a failed read for that list: coming back
// reads it again at once too (Codex discover r3, 1). Behind another tab the query is off, so nothing else starts a read
// either (a reconnect, a focus; Codex discover r3, 2), and a read going then is cancelled down to its request.
function useFeed<T>(
  key: string,
  path: string,
  what: string,
  parse: (body: unknown) => T,
  market: boolean,
  active: boolean,
  partFailed: (data: T) => boolean = () => false,
  partOf?: (body: unknown) => boolean,
) {
  const qc = useQueryClient()
  const wasActive = useRef(active)
  const result = useQuery({
    enabled: active,
    queryFn: async ({ signal }) => {
      if (!API_URL) throw new Error('This build has no backend address (EXPO_PUBLIC_API_URL), so it has no data.')
      for (let i = 1; ; i++) {
        const { body, res } = await getJson(path, what, signal)
        if (!market || res.headers?.get?.('x-cache') !== 'STALE') {
          const data = parse(body)
          if (partOf) partlyRead.set(key, partOf(body))
          return data
        }
        if (i === STALE_TRIES)
          throw new Error(`CoinGecko's newest figures for ${what} were still on their way. Try again in a moment.`)
        await pause(STALE_WAIT_MS, signal)
        if (signal.aborted) throw new Error(`The read of ${what} was cancelled.`)
      }
    },
    queryKey: ['discover', key],
    // The backend caches CoinGecko's two lists for five minutes, and its stored listings change when a collector runs.
    refetchInterval: active ? 5 * 60_000 : false,
    staleTime: FRESH_MS,
  })
  // After useQuery, so the query is already back on when this asks it to read: a query still off is skipped.
  useEffect(() => {
    const queryKey = ['discover', key]
    const back = active && !wasActive.current
    wasActive.current = active
    if (!active) void qc.cancelQueries({ queryKey })
    else if (back) {
      const q = qc.getQueryState(queryKey)
      const due =
        !q ||
        q.data === undefined ||
        q.status === 'error' ||
        q.isInvalidated ||
        partFailed(q.data as T) ||
        (q.status === 'success' && partlyRead.get(key) === true) ||
        Date.now() - q.dataUpdatedAt >= FRESH_MS
      // cancelRefetch false: a read the query starts itself as it turns back on is joined, never cancelled for another.
      if (due && q?.fetchStatus !== 'fetching')
        void qc.refetchQueries({ exact: true, queryKey }, { cancelRefetch: false })
    }
    // partFailed is a fixed rule per feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, qc])
  return result
}

export function useDiscoverLists(active = true) {
  const qc = useQueryClient()
  return useFeed(
    'lists',
    '/discover',
    'the listings',
    (body) => keepShown(parseDiscover(body), qc.getQueryData<DiscoverLists>(['discover', 'lists'])),
    false,
    active,
    (d) => d.unreadable.length > 0 || d.partial.length > 0,
  )
}
export const useTrending = (active = true) =>
  useFeed(
    'trending',
    '/coingecko/trending',
    'the trending list',
    parseTrending,
    true,
    active,
    undefined,
    (b) => readTrending(b).partial,
  )
export const useMovers = (active = true) =>
  useFeed(
    'movers',
    '/coingecko/movers',
    'the movers',
    parseMovers,
    true,
    active,
    undefined,
    (b) => readMovers(b).partial,
  )
