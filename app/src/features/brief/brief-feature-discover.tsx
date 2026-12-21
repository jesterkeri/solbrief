import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native'

import type { BriefEvent } from '@/features/brief/data/brief-types'
import { STARTER_TOKENS } from '@/features/brief/data/profile'
import { describeEvent, pct, price, usd } from '@/features/brief/data/describe-event'
import {
  useDiscoverLists,
  useMovers,
  useTrending,
  type DiscoverListKey,
  type DiscoverLists,
  type Mover,
  type TrendingPool,
} from '@/features/brief/data/discover-api'
import {
  Body,
  Box,
  Chip,
  Heading,
  LIME,
  LIME_INK,
  Notice,
  MainButton,
  Screen,
  Section,
  T,
  TokenLogo,
  usePalette,
} from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { Icon } from '@/features/brief/ui/icons'

type Filter = 'all' | 'tokens' | 'work' | 'code'
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'tokens', label: 'Tokens' },
  { key: 'work', label: 'Opportunities' },
  { key: 'code', label: 'Builders' },
]

function openEvent(id: string) {
  router.navigate({ params: { id }, pathname: '/event/[id]' })
}

// What one section shows: a spinner while it loads, the error with a way to retry, a line when nothing came back,
// or the rows. Each section has its own, so one failing feed never hides the others.
type Feed = { data: unknown; error: Error | null; isFetching: boolean; isPending: boolean; refetch: () => unknown }
// One list of the shared /discover answer: a list that came back unreadable is its own section's error alone, with
// the rows it showed before still there when it had some (then the section says it could not update).
const partOf = (feed: Feed, key: DiscoverListKey): Feed => {
  const L = feed.data as DiscoverLists | undefined
  if (!L?.unreadable.includes(key)) return feed
  return {
    ...feed,
    data: L[key] ?? undefined,
    error: new Error('This list from the server was not in the expected shape.'),
  }
}
function Feeding({
  children,
  empty,
  feed,
  isEmpty,
  what,
}: {
  children: ReactNode
  empty: string
  feed: Feed
  isEmpty: boolean
  what: string
}) {
  const c = usePalette()
  if (feed.isPending) return <ActivityIndicator accessibilityLabel={`Loading ${what}`} size="small" />
  // A failed read with no rows to keep is that read's error, never an empty "nothing right now" (Codex discover r2 N8).
  if (feed.error && (!feed.data || isEmpty)) {
    return (
      <View style={{ gap: 10 }}>
        <Notice body={feed.error.message} title={`We could not load ${what}`} tone="bad" />
        <MainButton busy={feed.isFetching} kind="quiet" label="Try again" onPress={() => void feed.refetch()} />
      </View>
    )
  }
  return (
    <>
      {isEmpty ? <Body>{empty}</Body> : children}
      {feed.error ? (
        <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
          <T accessibilityRole="alert" color={c.ink2} size={13} style={{ flex: 1 }}>{`We could not update ${what}.`}</T>
          <Pressable
            accessibilityRole="button"
            disabled={feed.isFetching}
            hitSlop={10}
            onPress={() => void feed.refetch()}
          >
            <T color={c.primary} f="button" size={14}>
              {feed.isFetching ? 'Trying...' : 'Try again'}
            </T>
          </Pressable>
        </View>
      ) : null}
    </>
  )
}

function Credit() {
  const c = usePalette()
  return <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13, paddingHorizontal: 4 }} />
}

function Move({ value }: { value: number | null }) {
  const c = usePalette()
  const text = value === null ? 'No 24 h move' : `${pct(value)} in 24 h`
  const up = value !== null && value > 0
  return (
    <View
      style={{
        alignSelf: 'flex-end',
        backgroundColor: up ? LIME : c.chip,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 2,
      }}
    >
      <T color={up ? LIME_INK : c.ink2} f="semi" size={12}>
        {text}
      </T>
    </View>
  )
}

function TokenRow({
  first,
  left,
  logo,
  onPress,
  sub,
  title,
  value,
  move,
  verified,
}: {
  first: boolean
  left?: string
  logo: string
  // A row that opens something is a button with a chevron; one that does not stays plain text.
  onPress?: () => void
  // The app's logo is drawn only when the row is known to be that token; otherwise its first letter.
  verified?: boolean
  move: number | null
  sub: string
  title: string
  value: string | null
}) {
  const c = usePalette()
  const row = {
    alignItems: 'center',
    borderTopColor: c.line,
    borderTopWidth: first ? 0 : 1,
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 12,
  } as const
  const inside = (
    <>
      {left ? (
        <T color={c.ink3} f="semi" size={13} style={{ minWidth: 22 }}>
          {left}
        </T>
      ) : null}
      <TokenLogo letter={!verified} size={40} symbol={logo} />
      <View style={{ flex: 1, gap: 2 }}>
        <T f="button" lh={21} size={16}>
          {title}
        </T>
        <T color={c.ink3} size={13}>
          {sub}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', flexShrink: 1, gap: 4 }}>
        {value ? (
          <T f="button" size={15} style={{ fontVariant: ['tabular-nums'] }}>
            {value}
          </T>
        ) : null}
        <Move value={move} />
      </View>
      {onPress ? <Icon color={c.ink3} name="chevron" size={18} /> : null}
    </>
  )
  return onPress ? (
    <Pressable
      accessibilityHint="Opens the token check for this token"
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [row, { opacity: pressed ? 0.6 : 1 }]}
    >
      {inside}
    </Pressable>
  ) : (
    <View accessible style={row}>
      {inside}
    </View>
  )
}

// The base token of a pool called "SHACK / JUP" is the first name.
const baseOf = (pool: string) => pool.split('/')[0]?.trim() || pool

function Trending({ pools }: { pools: TrendingPool[] }) {
  return (
    <Box style={{ gap: 0, paddingVertical: 6 }}>
      {pools.map((p, n) => (
        <TokenRow
          first={n === 0}
          key={p.id}
          left={`#${n + 1}`}
          logo={baseOf(p.name)}
          move={p.change24h}
          // The pool's base token opens in the token checker, which comes back here on Back.
          onPress={p.token ? () => router.navigate({ params: { address: p.token! }, pathname: '/token' }) : undefined}
          sub={[
            p.volume24hUsd !== null ? `${usd(p.volume24hUsd)} traded` : null,
            p.liquidityUsd !== null ? `${usd(p.liquidityUsd)} in the pool` : null,
          ]
            .filter(Boolean)
            .join(', ')}
          title={p.name}
          value={p.priceUsd !== null ? price(p.priceUsd) : null}
        />
      ))}
    </Box>
  )
}

function Movers({ gainers, losers }: { gainers: Mover[]; losers: Mover[] }) {
  const c = usePalette()
  const [side, setSide] = useState<'up' | 'down'>('up')
  const list = side === 'up' ? gainers : losers
  // The name and symbol each row is shown under. Two coins shown under the same ones are told apart by their
  // CoinGecko id, so one is never taken for the other (Codex discover r4, 8).
  const shownAs = (m: Mover) => {
    const known = STARTER_TOKENS.find((t) => t.coingeckoId === m.id)
    return `${(known?.name ?? m.name).toLowerCase()}|${(known?.symbol ?? m.symbol).toLowerCase()}`
  }
  const twice = new Set([...gainers, ...losers].map(shownAs).filter((k, i, all) => all.indexOf(k) !== i))
  // A coin we do not know by its id, shown under the name and symbol of one we do, is told apart too, whether or not
  // the one we know is ranked (Codex discover r5, 6).
  const ours = new Set(STARTER_TOKENS.map((t) => `${t.name.toLowerCase()}|${t.symbol.toLowerCase()}`))
  const qualify = (m: Mover) =>
    twice.has(shownAs(m)) || (!STARTER_TOKENS.some((t) => t.coingeckoId === m.id) && ours.has(shownAs(m)))
  return (
    <View style={{ gap: 10 }}>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
        {(['up', 'down'] as const).map((k) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: side === k }}
            hitSlop={6}
            key={k}
            onPress={() => setSide(k)}
            style={{
              backgroundColor: side === k ? c.primary : c.chip,
              borderRadius: 999,
              minHeight: 40,
              justifyContent: 'center',
              paddingHorizontal: 16,
            }}
          >
            <T color={side === k ? '#FFFFFF' : c.ink2} f="bold" size={14}>
              {k === 'up' ? 'Gainers' : 'Losers'}
            </T>
          </Pressable>
        ))}
      </View>
      {list.length ? (
        <Box style={{ gap: 0, paddingVertical: 6 }}>
          {list.map((m, n) => {
            // The price and the move are the CoinGecko id's, so a coin we know by its id wears our name, symbol and
            // logo for it, whatever name or symbol the row gives (Codex discover r1 F8, r2 N6).
            const known = STARTER_TOKENS.find((t) => t.coingeckoId === m.id)
            const symbol = known?.symbol ?? m.symbol
            return (
              <TokenRow
                first={n === 0}
                key={m.id}
                logo={symbol}
                verified={!!known}
                move={m.change24h}
                sub={`${symbol}${qualify(m) ? ` (CoinGecko id ${m.id})` : ''}, ${usd(m.volume24hUsd)} traded`}
                title={known?.name ?? m.name}
                value={m.priceUsd !== null ? price(m.priceUsd) : null}
              />
            )
          })}
        </Box>
      ) : (
        <Body>{side === 'up' ? 'No Solana coin is up today.' : 'No Solana coin is down today.'}</Body>
      )}
    </View>
  )
}

function EventRow({ event, first, now }: { event: BriefEvent; first: boolean; now: string }) {
  const c = usePalette()
  const v = describeEvent(event, new Date(now))
  return (
    <Pressable
      accessibilityHint="Opens the evidence for this one."
      accessibilityRole="button"
      onPress={() => openEvent(event.id)}
      style={{
        alignItems: 'center',
        borderTopColor: c.line,
        borderTopWidth: first ? 0 : 1,
        flexDirection: 'row',
        gap: 12,
        minHeight: 64,
        paddingVertical: 12,
      }}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <T f="button" lh={21} size={16}>
          {v.title}
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Chip label={v.kind} />
          {v.chips.slice(0, 2).map((x) => (
            <Chip key={x} label={x} />
          ))}
        </View>
      </View>
      <Icon color={c.ink3} name="chevron" size={18} />
    </Pressable>
  )
}

function EventList({ events, now }: { events: BriefEvent[]; now: string }) {
  return (
    <Box style={{ gap: 0, paddingVertical: 6 }}>
      {events.map((e, n) => (
        <EventRow event={e} first={n === 0} key={e.id} now={now} />
      ))}
    </Box>
  )
}

export function BriefFeatureDiscover() {
  const c = usePalette()
  const [filter, setFilter] = useState<Filter>('all')
  const [pulling, setPulling] = useState(false)
  // Polling stops while another tab is in front, and starts again when Discover is (Codex discover r2 N10).
  const [active, setActive] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setActive(true)
      return () => setActive(false)
    }, []),
  )
  const lists = useDiscoverLists(active)
  const trending = useTrending(active)
  const movers = useMovers(active)
  const show = (k: Exclude<Filter, 'all'>) => filter === 'all' || filter === k
  const L = lists.data

  return (
    <Screen
      refreshControl={
        <RefreshControl
          onRefresh={() => {
            setPulling(true)
            void Promise.all([lists.refetch(), trending.refetch(), movers.refetch()]).finally(() => setPulling(false))
          }}
          refreshing={pulling}
          tintColor={c.primary}
        />
      }
    >
      <Heading dim="Discover" title="Solana today." />

      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {FILTERS.map((f) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: filter === f.key }}
            hitSlop={4}
            key={f.key}
            onPress={() => setFilter(f.key)}
            style={{
              backgroundColor: filter === f.key ? c.primary : c.chip,
              borderRadius: 999,
              justifyContent: 'center',
              minHeight: 40,
              paddingHorizontal: 16,
            }}
          >
            <T color={filter === f.key ? '#FFFFFF' : c.ink2} f="bold" size={14}>
              {f.label}
            </T>
          </Pressable>
        ))}
      </View>

      {show('tokens') ? (
        <>
          <Section title="Trending">
            <Feeding
              empty="No trending pools came back."
              feed={trending}
              isEmpty={!trending.data?.length}
              what="the trending pools"
            >
              <Trending pools={trending.data ?? []} />
            </Feeding>
            {trending.data?.length ? <Credit /> : null}
          </Section>
          <Section title="Top movers, 24h">
            <Feeding
              empty={
                movers.data?.ranked
                  ? 'No Solana coin that traded enough moved in the last 24 hours.'
                  : 'No Solana coin traded enough to rank.'
              }
              feed={movers}
              isEmpty={!movers.data || (!movers.data.gainers.length && !movers.data.losers.length)}
              what="the top movers"
            >
              <Movers gainers={movers.data?.gainers ?? []} losers={movers.data?.losers ?? []} />
            </Feeding>
            {movers.data && (movers.data.gainers.length || movers.data.losers.length) ? <Credit /> : null}
          </Section>
        </>
      ) : null}

      {show('work') ? (
        <>
          <Section title="Open opportunities">
            <Feeding
              empty="No open bounty or hackathon right now."
              feed={partOf(lists, 'opportunities')}
              isEmpty={!L?.opportunities?.length}
              what="the opportunities"
            >
              <EventList events={L?.opportunities ?? []} now={L?.asOf.opportunities ?? ''} />
            </Feeding>
          </Section>
          <Section title="Solana jobs">
            <Feeding
              empty="No open Superteam project right now."
              feed={partOf(lists, 'jobs')}
              isEmpty={!L?.jobs?.length}
              what="the jobs"
            >
              <EventList events={L?.jobs ?? []} now={L?.asOf.jobs ?? ''} />
            </Feeding>
            {L?.jobs?.length ? (
              <T color={c.ink3} size={13}>
                Projects posted on Superteam Earn.
              </T>
            ) : null}
          </Section>
        </>
      ) : null}

      {show('code') ? (
        <Section title="Recent SDK versions">
          <Feeding
            empty="No new SDK version in the last 30 days."
            feed={partOf(lists, 'sdk')}
            isEmpty={!L?.sdk?.length}
            what="the SDK versions"
          >
            <EventList events={L?.sdk ?? []} now={L?.asOf.sdk ?? ''} />
          </Feeding>
        </Section>
      ) : null}
    </Screen>
  )
}
