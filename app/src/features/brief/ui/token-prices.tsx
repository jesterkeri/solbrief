import { useEffect, useState } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'

import { observedLabel, pct, price } from '@/features/brief/data/describe-event'
import type { usePrices } from '@/features/brief/data/prices-api'
import { STARTER_TOKENS } from '@/features/brief/data/profile'
import { Box, Section, usePalette } from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'

// CoinGecko refreshes these every minute or so; a reading older than this is said to be old.
const OLD_MS = 3_600_000
// `now` can trail a request that just finished by half a minute; further behind means the clock was set back.
const SET_BACK_MS = 120_000

// The phone's clock, looked at again every half minute, when the app comes back to the front and when a request
// finishes (`results` changes), so a price grows old on screen even when no new request has finished.
function useNow(results: string) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const look = () => setNow(Date.now())
    look()
    const timer = setInterval(look, 30_000)
    const sub = AppState.addEventListener('change', look)
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [results])
  return now
}

// The followed tokens now: CoinGecko's price and 24 hour move, with its credit right under them. They are
// context for the brief, so they sit below Today's one and are not ranked.
export function TokenPrices({ prices, tokens }: { prices: ReturnType<typeof usePrices>; tokens: string[] }) {
  const c = usePalette()
  const { data, dataUpdatedAt, error, errorUpdatedAt, isPending, refetch } = prices
  const now = useNow(`${dataUpdatedAt} ${errorUpdatedAt}`)
  const shown = tokens.flatMap((t) => data?.[t] ?? [])
  // The oldest reading shown, so the time is never newer than any price above it.
  const oldest = shown.map((p) => p.updatedAt).sort()[0]
  // If the phone's clock was set back since the prices came, its time then says nothing about their age now, so
  // the corrected clock is compared with CoinGecko's own time for the reading.
  const setBack = now < dataUpdatedAt - SET_BACK_MS
  const readAt = setBack ? Date.parse(oldest ?? '') : Math.min(...shown.map((p) => p.phoneTime))
  const old = now - readAt > OLD_MS
  return (
    <Section title="Your tokens now">
      <Box>
        {tokens.map((symbol) => {
          const p = data?.[symbol]
          const move = p?.change24h == null ? null : pct(p.change24h)
          const name = STARTER_TOKENS.find((t) => t.symbol === symbol)?.name ?? symbol
          return (
            <View accessible key={symbol} style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.ink, fontSize: 17, fontWeight: '800' }}>{symbol}</Text>
                <Text style={{ color: c.ink3, fontSize: 13 }}>{name}</Text>
              </View>
              {p ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ color: c.ink, fontSize: 17, fontWeight: '800' }}>{price(p.usd)}</Text>
                  <Text style={{ color: c.ink2, fontSize: 13 }}>{move ? `${move} in 24 h` : 'No 24 h move'}</Text>
                </View>
              ) : (
                <Text style={{ color: c.ink3, fontSize: 14 }}>{isPending ? 'Loading...' : 'No price right now'}</Text>
              )}
            </View>
          )
        })}
        {error ? (
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
            <Text accessibilityRole="alert" style={{ color: c.ink2, flex: 1, fontSize: 14, lineHeight: 20 }}>
              {data ? 'We could not update the prices.' : 'We could not load the prices.'}
            </Text>
            <Pressable accessibilityRole="button" hitSlop={10} onPress={() => void refetch()}>
              <Text style={{ color: c.primary, fontSize: 15, fontWeight: '800' }}>Try again</Text>
            </Pressable>
          </View>
        ) : null}
      </Box>
      {shown.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 4 }}>
          <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
          {oldest ? <Text style={{ color: c.ink3, fontSize: 13 }}>{`Prices at ${observedLabel(oldest)}`}</Text> : null}
          {old ? <Text style={{ color: c.ink2, fontSize: 13 }}>These prices are over an hour old.</Text> : null}
        </View>
      ) : null}
    </Section>
  )
}
