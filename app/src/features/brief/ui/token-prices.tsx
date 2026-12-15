import { useEffect, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'

import { observedLabel, pct, price } from '@/features/brief/data/describe-event'
import { ageOf, clock, type usePrices } from '@/features/brief/data/prices-api'
import { STARTER_TOKENS } from '@/features/brief/data/profile'
import { Box, LIME, LIME_INK, Section, T, TokenLogo, usePalette } from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'

// CoinGecko refreshes these every minute or so; a reading older than this is said to be old.
const OLD_MS = 3_600_000
// The phone's clocks, looked at again every half minute, when the app comes back to the front and when a request
// finishes (`results` changes), so a price grows old on screen even when no new request has finished.
function useNow(results: string) {
  const [now, setNow] = useState(clock)
  useEffect(() => {
    const look = () => setNow(clock())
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
  const { data, dataUpdatedAt, error, errorUpdatedAt, isFetching, isPending, refetch } = prices
  const now = useNow(`${dataUpdatedAt} ${errorUpdatedAt}`)
  const shown = tokens.flatMap((t) => data?.[t] ?? [])
  return (
    <Section title="Your tokens now">
      <Box style={{ gap: 0, paddingVertical: 6 }}>
        {tokens.map((symbol, n) => {
          const p = data?.[symbol]
          const move = p?.change24h == null ? null : pct(p.change24h)
          const up = !!move?.startsWith('+')
          const name = STARTER_TOKENS.find((t) => t.symbol === symbol)?.name ?? symbol
          return (
            <View
              accessible
              key={symbol}
              style={{
                alignItems: 'center',
                borderTopColor: c.line,
                borderTopWidth: n ? 1 : 0,
                flexDirection: 'row',
                gap: 14,
                paddingVertical: 14,
              }}
            >
              <TokenLogo size={44} symbol={symbol} />
              <View style={{ flex: 1, gap: 2 }}>
                <T f="button" size={16}>
                  {symbol}
                </T>
                <T color={c.ink3} size={13}>
                  {name}
                </T>
              </View>
              {p ? (
                <View style={{ alignItems: 'flex-end', flexShrink: 1, gap: 4 }}>
                  <T f="button" size={17} style={{ fontVariant: ['tabular-nums'] }}>
                    {price(p.usd)}
                  </T>
                  <View
                    style={{
                      backgroundColor: up ? LIME : c.chip,
                      borderRadius: 999,
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                    }}
                  >
                    <T color={up ? LIME_INK : c.ink2} f="semi" size={12}>
                      {move ? `${move} in 24 h` : 'No 24 h move'}
                    </T>
                  </View>
                  <T color={c.ink3} size={12}>{`Read ${observedLabel(p.updatedAt)}`}</T>
                  {ageOf(p, now) > OLD_MS ? (
                    <T color={c.ink2} f="semi" size={12}>
                      This is over an hour old.
                    </T>
                  ) : null}
                </View>
              ) : (
                <T color={c.ink3} size={14}>
                  {isPending ? 'Loading...' : 'No price right now'}
                </T>
              )}
            </View>
          )
        })}
        {error ? (
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10, paddingVertical: 12 }}>
            <T accessibilityRole="alert" color={c.ink2} lh={20} size={14} style={{ flex: 1 }}>
              {data ? 'We could not update the prices.' : 'We could not load the prices.'}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: isFetching, disabled: isFetching }}
              disabled={isFetching}
              hitSlop={10}
              onPress={() => void refetch()}
            >
              <T color={c.primary} f="button" size={15}>
                {isFetching ? 'Trying...' : 'Try again'}
              </T>
            </Pressable>
          </View>
        ) : null}
      </Box>
      {shown.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 4 }}>
          <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
          {error ? (
            <T color={c.ink2} size={13}>
              These prices may be out of date.
            </T>
          ) : null}
        </View>
      ) : null}
    </Section>
  )
}
