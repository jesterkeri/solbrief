import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from 'react-native'

import { Busy } from '@/features/brief/data/brief-api'
import { observedLabel } from '@/features/brief/data/describe-event'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import {
  Backdrop,
  BackButton,
  Body,
  Box,
  FONT,
  Heading,
  MainButton,
  Notice,
  Section,
  T,
  useInsets,
  usePalette,
} from '@/features/brief/ui/brief-ui'
import { Icon } from '@/features/brief/ui/icons'
import { ellipsify } from '@/features/wallet/util/ellipsify'

import {
  clock,
  looksLikeAddress,
  searchText,
  useHolderChart,
  serverTime,
  useTokenChart,
  useTokenInfo,
  useTokenMarket,
  useTokenSearch,
  useTopHolders,
} from './data/token-api'
import {
  chartPriceClash,
  chartStats,
  holderClash,
  holderCountImpossible,
  holderEvidence,
  checks,
  holderHistoryProblem,
  infoChecks,
  liquidityText,
  marketMissing,
  holderTrend,
  lookalike,
  share,
  closedWeek,
  historyGap,
  sincePoolOpened,
  type Check,
  type TokenHit,
  type TokenInfo,
  type TokenMarket,
  usd,
  verdict,
  type Verdict,
} from './data/token-report'
import { Spark } from './ui/token-spark'

const TONE = { bad: '#FF6E5C', clear: '#C6F36B', good: '#C6F36B', unknown: '#9A93A8' } as const

// Price with enough digits to see a move on a sub-cent token: four significant digits, written out in full,
// never in exponent form ($0.0000004567, not $4.567e-7; adversary r2).
function price(n: number): string {
  if (n >= 1) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`
  if (!(n > 0)) return '$0'
  // Built from the exponent form, so no digit limit can round a positive price to zero (adversary r3).
  const [mantissa, exp] = n.toExponential(3).split('e')
  const zeros = -Number(exp) - 1
  if (zeros < 0) return price(1)
  return `$0.${'0'.repeat(zeros)}${mantissa!.replace('.', '')}`
}
// One decimal, but a price still above zero is never shown as 100.0% down (adversary r5), and a move too small to
// show is 0.0%, never -0.0% (adversary r7).
// Only a fall is held under 100%: nothing above zero falls all the way. A rise of 99.96% is +100.0% (adversary r9).
const oneDecimal = (n: number) => {
  if (n > -100 && n <= -99.95) return '-99.9'
  const s = n.toFixed(1)
  return s === '-0.0' ? '0.0' : s
}
// The sign and the colour follow the figure as shown: a move that rounds to 0.0% is neither up nor down.
const shown = (n: number) => Number(oneDecimal(n))
const pct = (n: number) => `${shown(n) > 0 ? '+' : ''}${oneDecimal(n)}%`

// The token checker: search by name, symbol or address, then one token's market and its warning signs.
// `start` is an address to open straight away (a link from elsewhere in the app).
export function TokenFeatureCheck({ start }: { start?: string }) {
  const c = usePalette()
  const insets = useInsets()
  const [text, setText] = useState(start ?? '')
  // An address is opened, never searched as a name, so Back from its report does not search it (adversary r32). The
  // same cleaning as a typed one, so a link's address with an invisible character in it still opens.
  const opened = start ? searchText(start) : null
  const [submitted, setSubmitted] = useState<string | null>(opened && looksLikeAddress(opened) ? null : opened)
  const [address, setAddress] = useState<string | null>(opened && looksLikeAddress(opened) ? opened : null)
  const [bad, setBad] = useState(false)
  const goBack = () =>
    address && !start ? setAddress(null) : router.canGoBack() ? router.back() : router.navigate('/')

  const submit = (raw: string) => {
    const q = searchText(raw)
    const isAddress = q !== null && looksLikeAddress(q)
    setBad(!q)
    setSubmitted(isAddress ? null : q)
    setAddress(isAddress ? q : null)
  }
  const paste = async () => {
    const s = (await Clipboard.getStringAsync()).trim()
    setText(s)
    submit(s)
  }

  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={{
          gap: 20,
          padding: 20,
          paddingBottom: 40 + insets.bottom,
          paddingTop: Math.max(insets.top, 24) + 8,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton color={c.ink} fill={c.chip} onPress={goBack} />
        <Heading dim="Token checker" title="Check before you buy." />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput
            accessibilityLabel="Token name, symbol or address"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={60}
            onChangeText={setText}
            onSubmitEditing={() => submit(text)}
            placeholder="Name, symbol or address"
            placeholderTextColor={c.ink3}
            returnKeyType="search"
            style={{
              backgroundColor: c.bg,
              borderColor: c.outline,
              borderRadius: 14,
              borderWidth: 1,
              color: c.ink,
              flex: 1,
              fontFamily: FONT.body,
              fontSize: 16,
              minHeight: 56,
              paddingHorizontal: 16,
            }}
            value={text}
          />
          <Pressable
            accessibilityLabel="Paste an address"
            accessibilityRole="button"
            onPress={() => void paste()}
            style={({ pressed }) => ({
              alignItems: 'center',
              backgroundColor: c.chip,
              borderRadius: 14,
              justifyContent: 'center',
              minHeight: 56,
              opacity: pressed ? 0.7 : 1,
              paddingHorizontal: 16,
            })}
          >
            <T f="button" size={15}>
              Paste
            </T>
          </Pressable>
        </View>
        <MainButton disabled={!text.trim()} label="Check" onPress={() => submit(text)} />
        {bad ? (
          <Notice
            body="Type at least 2 letters or numbers, or paste a Solana token address. For a 1-character symbol, search its name or paste its address."
            title="Nothing to search for"
          />
        ) : null}

        {address ? (
          <Report address={address} />
        ) : submitted ? (
          <Results onPick={(h) => setAddress(h.address)} query={submitted} />
        ) : (
          <Body muted>
            Paste a token&apos;s address, or search by name. You get its price, liquidity and the warning signs
            CoinGecko&apos;s data shows: who can mint or freeze it, how much the top wallets hold, how new it is and who
            is selling.
          </Body>
        )}
      </ScrollView>
    </View>
  )
}

function Results({ query, onPick }: { query: string; onPick: (h: TokenHit) => void }) {
  const c = usePalette()
  const search = useTokenSearch(query)
  if (search.isPending) return <ActivityIndicator color={c.primary} />
  if (search.error)
    return <Failed error={search.error} retry={() => void search.refetch()} title="The search did not work" />
  const hits = search.data
  if (!hits.length) return <Notice body={`CoinGecko found no Solana pool for “${query}”.`} title="No tokens found" />
  return (
    <Section title="Pick the token">
      <SavedNote at={hits.staleAt} what="These results are" />
      <Box>
        {hits.slice(0, 10).map((h, i) => (
          <Pressable
            accessibilityHint="Checks this token."
            accessibilityRole="button"
            key={h.address}
            onPress={() => onPick(h)}
            style={({ pressed }) => ({
              alignItems: 'center',
              borderBottomColor: c.line,
              borderBottomWidth: i === Math.min(hits.length, 10) - 1 ? 0 : 1,
              flexDirection: 'row',
              gap: 12,
              minHeight: 56,
              opacity: pressed ? 0.7 : 1,
              paddingVertical: 8,
            })}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <T f="semi" size={16}>{`${h.symbol} · ${h.name}`}</T>
              <T color={c.ink3} size={13}>
                {`${ellipsify(h.address)}${h.liquidityUsd !== null ? ` · ${usd(h.liquidityUsd)} in the pools found` : ''}`}
              </T>
            </View>
            <Icon color={c.ink2} name="chevron" size={18} />
          </Pressable>
        ))}
      </Box>
      <Body muted>Names and symbols can be copied by anyone. Check the address before you buy.</Body>
      <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
    </Section>
  )
}

function Report({ address }: { address: string }) {
  const c = usePalette()
  const market = useTokenMarket(address)
  const info = useTokenInfo(address)
  // Ages are counted from when the market answer was read, so they match the numbers beside them: on the Worker's
  // clock, not the phone's (adversary r20), and from the saved copy's read when the Worker served that (Codex token
  // r1, 8).
  const now = market.data?.staleAt ?? market.data?.readAt ?? serverTime(market.dataUpdatedAt)
  const from = clock(now)

  if (market.isPending) return <ActivityIndicator color={c.primary} />
  // A report already on screen stays when reading it again fails; it says so, with Try again (adversary r6). So does
  // a saved copy the Worker served because it could not refresh it (CoinGecko down, or another read under way).
  if (market.data && (market.error || market.data.staleAt !== undefined))
    return (
      <View style={{ gap: 12 }}>
        <Body muted>
          {market.error
            ? `Could not update just now, so these figures are from ${from}.`
            : `These figures could not be refreshed just now, so they are from ${from}.`}
        </Body>
        <MainButton kind="quiet" label="Try again" onPress={() => void market.refetch()} />
        <Loaded dated info={info} m={market.data} now={now} />
      </View>
    )
  // The market answer failed, but the safety details and holders do not need it (Codex token r1, 9).
  if (market.error)
    return (
      <View style={{ gap: 20 }}>
        <Failed error={market.error} retry={() => void market.refetch()} title="We could not check this token" />
        <SafetyOnly address={address} info={info} />
      </View>
    )
  if (!market.data) {
    return (
      <Notice
        body={`CoinGecko has no Solana token at ${ellipsify(address)}. Check the address.`}
        title="Token not found"
      />
    )
  }
  return <Loaded info={info} m={market.data} now={now} />
}

// What the safety details and the holders show when the market answer could not be read: a warning among them still
// counts, and every check that needs the market is listed as not reported (Codex token r1, 9).
function SafetyOnly({ address, info }: { address: string; info: ReturnType<typeof useTokenInfo> }) {
  const c = usePalette()
  const top = useTopHolders(address)
  const held = comparedOf(top)
  const ev = held ? holderEvidence(held) : null
  const listed = ev?.share ?? null
  const wallets = ev?.wallets ?? null
  const named = ev?.named ?? null
  // A refresh that failed keeps its earlier answer in the query, but that answer is not today's check (Codex token r2, 1).
  const i: TokenInfo | null = info.error ? null : (info.data ?? null)
  // The holder history is checked against the last safety details that loaded, also after a failed retry: a count
  // they contradicted is not brought back by a read that failed (adversary r43). Used for that check only.
  const lastInfo: TokenInfo | null = info.data ?? null
  const checking = info.isPending || top.isPending
  const cs = [...unlisted(infoChecks(i, listed, wallets, named), top.error, ev?.incomplete), ...marketMissing()]
  const v: Verdict = checking
    ? { detail: 'Waiting for the rest of CoinGecko’s data.', title: 'Still checking', tone: 'unknown' }
    : verdict(cs)
  return (
    <View style={{ gap: 20 }}>
      <Box>
        <T color={TONE[v.tone]} f="button" lh={27} size={22}>
          {v.title}
        </T>
        <Body>{v.detail}</Body>
      </Box>
      {checking ? <ActivityIndicator color={c.primary} /> : null}
      {info.error ? (
        <Failed
          error={info.error}
          retry={() => void info.refetch()}
          title="Safety details did not load: mint, freeze, honeypot and holders are not checked"
        />
      ) : null}
      {checking ? null : (
        <Section title="What the data shows">
          <SavedNote at={info.error ? undefined : info.data?.staleAt} what="The safety details are" />
          <Box>
            {cs.map((x, n) => (
              <CheckRow check={x} key={x.title} last={n === cs.length - 1} />
            ))}
          </Box>
          <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
        </Section>
      )}
      <Holders
        address={address}
        count={lastInfo?.holders?.count ?? null}
        atLeast={lastInfo?.holders?.walletsAtLeast ?? null}
        top10={lastInfo?.holders?.top10Pct ?? null}
        countImpossible={holderCountImpossible(lastInfo?.holders)}
        countPending={info.isPending}
        worth={null}
      />
    </View>
  )
}

// The report once the market answer is in. The verdict waits for the safety details and the look-alike search, so it
// never says anything before every check it counts has come back.
function Loaded({
  dated = false,
  info,
  m,
  now,
}: {
  // The market figures are from `now`, an earlier read: the update failed, or the Worker served its saved copy.
  dated?: boolean
  info: ReturnType<typeof useTokenInfo>
  m: TokenMarket
  now: number
}) {
  const c = usePalette()
  // A copy can share the symbol or only the name, so both are searched (adversary r3). A bigger token found by either
  // is flagged even when the other could not be searched or failed (adversary r11); but a pass needs both, so a missing
  // or failed one otherwise leaves the check not reported.
  const asQuery = (s: string) => {
    const t = searchText(s)
    return t && !looksLikeAddress(t) ? t : null
  }
  const symbolQuery = asQuery(m.symbol)
  // A name the market answer did not give is not searched as the symbol standing in for it: the name search is then
  // missing, so the check cannot pass, though a copy the symbol search shows still warns (Codex token r7, 2).
  const nameQuery = m.unnamed ? null : asQuery(m.name)
  const bySymbol = useTokenSearch(symbolQuery)
  const byName = useTokenSearch(nameQuery === symbolQuery ? null : nameQuery)
  const searches = [symbolQuery ? bySymbol : null, nameQuery && nameQuery !== symbolQuery ? byName : null].filter(
    (s) => s !== null,
  )
  const partial = !symbolQuery || !nameQuery || searches.some((s) => s.error)
  // A refresh that failed keeps its earlier answer in the query, but that answer is not today's check (Codex token r2, 1).
  const i: TokenInfo | null = info.error ? null : (info.data ?? null)
  // The holder history is checked against the last safety details that loaded, also after a failed retry: a count
  // they contradicted is not brought back by a read that failed (adversary r43). Used for that check only.
  const lastInfo: TokenInfo | null = info.data ?? null
  const hitsOf = (s: (typeof searches)[number]) => (s.error ? undefined : s.data)
  const found = searches.some((s) => hitsOf(s))
    ? lookalike(
        m,
        searches.flatMap((s) => hitsOf(s) ?? []),
        i?.coingeckoId ?? null,
      )
    : null
  // Not made until the safety details are in too: they are the second source of the coin id that clears a token
  // (adversary r17). Without them a copy cannot be called either.
  const copy =
    searches.some((s) => s.isPending && !s.error) || info.isPending
      ? undefined
      : found && (!partial || found.tone === 'bad') && !(found.tone === 'bad' && info.error)
        ? found
        : lookalike(m, null)
  const searchError = searches.find((s) => s.error)?.error ?? null
  // The holders list shown below is checked against the summary's top-10 share; the verdict waits for it.
  const top = useTopHolders(m.address)
  const held = comparedOf(top)
  const ev = held ? holderEvidence(held) : null
  const listed = ev?.share ?? null
  const wallets = ev?.wallets ?? null
  const named = ev?.named ?? null
  // Until the safety details answer, their rows say so, never "CoinGecko did not report this" (adversary r11).
  // The holder row waits for the holders list too, which can show the summary's share is wrong (adversary r17).
  const cs = unlisted(checks(m, i, now, copy, listed, wallets, named), top.error, ev?.incomplete).map((x) =>
    info.isPending && INFO_ROWS.includes(x.title)
      ? { ...x, detail: 'Still loading from CoinGecko.', loading: true }
      : top.isPending && HOLDER_ROWS.includes(x.title)
        ? {
            detail: 'Still loading from CoinGecko.',
            loading: true,
            title: 'Holder concentration',
            tone: 'unknown' as const,
          }
        : x,
  )
  const checking = info.isPending || !copy || top.isPending
  // Every input the verdict counts dates it: the safety details and the searches can be saved copies too (Codex token
  // r4, 2).
  const infoSaved = info.error ? undefined : info.data?.staleAt
  const searchSaved = oldest(...searches.map((s) => hitsOf(s)?.staleAt))
  const v: Verdict = checking
    ? { detail: 'Waiting for the rest of CoinGecko’s data.', title: 'Still checking', tone: 'unknown' }
    : dated || infoSaved !== undefined || searchSaved !== undefined
      ? datedVerdict(verdict(cs), {
          info: infoSaved,
          market: dated ? now : undefined,
          search: searchSaved,
        })
      : verdict(cs)
  return (
    <View style={{ gap: 20 }}>
      <Summary m={m} />
      <Box>
        <T color={TONE[v.tone]} f="button" lh={27} size={22}>
          {v.title}
        </T>
        <Body>{v.detail}</Body>
      </Box>
      {checking ? <ActivityIndicator color={c.primary} /> : null}
      {info.error ? (
        <Failed
          error={info.error}
          retry={() => void info.refetch()}
          title="Safety details did not load: mint, freeze, honeypot and holders are not checked"
        />
      ) : null}
      {!info.isPending && !info.error && !info.data ? (
        <Notice
          body="CoinGecko has no safety details for this token, so mint, freeze, honeypot and holders are not checked."
          title="Safety details missing"
        />
      ) : null}
      <Section title="What the data shows">
        <SavedNote
          at={oldest(info.error ? undefined : info.data?.staleAt, ...searches.map((s) => hitsOf(s)?.staleAt))}
          what="The safety details and the look-alike search are"
        />
        <Box>
          {cs.map((x, n) => (
            <CheckRow check={x} key={x.title} last={n === cs.length - 1} />
          ))}
        </Box>
        {searchError ? (
          // The look-alike search can be tried again on its own (adversary r6).
          <Failed
            error={searchError}
            retry={() => searches.forEach((s) => s.error && void s.refetch())}
            title="The search for look-alike names did not load"
          />
        ) : null}
        <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
      </Section>
      <Week m={m} />
      <Holders
        address={m.address}
        count={lastInfo?.holders?.count ?? null}
        atLeast={lastInfo?.holders?.walletsAtLeast ?? null}
        top10={lastInfo?.holders?.top10Pct ?? null}
        countImpossible={holderCountImpossible(lastInfo?.holders)}
        countPending={info.isPending}
        worth={m.fdvUsd ?? m.marketCapUsd}
      />
      <Facts info={i} m={m} now={now} wallets={named} />
      <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
      <Body muted>
        {i?.gtScore !== null && i?.gtScore !== undefined
          ? // Rounded down: 99.6 is never shown as a perfect score (adversary r24).
            `GeckoTerminal score ${Math.floor(i.gtScore)} of 100${i.gtVerified ? ', verified' : ''}. `
          : ''}
        Not advice. A token can pass every check here and still lose its value.
      </Body>
    </View>
  )
}

// A ratio under 0.05 would round to "0.0×", as if nothing traded (adversary r7).
const ratio = (r: number) => (r >= 10 ? `${Math.round(r)}×` : r < 0.05 ? 'under 0.1×' : `${r.toFixed(1)}×`)

// Price over 7 days in the biggest pool: how far below its high it is, and whether today's trading is unusual.
function Week({ m }: { m: TokenMarket }) {
  const c = usePalette()
  const pool = m.poolsMissing ? null : (m.pools[0] ?? null)
  const chart = useTokenChart(pool?.address ?? null, m.address)
  let body: React.ReactNode
  if (m.poolsMissing)
    body = (
      <Body muted>
        CoinGecko’s answer leaves out or does not fully describe some of this token’s top pools, so its biggest pool is
        not known and there is no price history.
      </Body>
    )
  else if (!pool) body = <Body muted>CoinGecko lists no pool for this token, so there is no price history.</Body>
  else if (chart.isPending) body = <ActivityIndicator color={c.primary} />
  else if (chart.error)
    body = <Failed error={chart.error} retry={() => void chart.refetch()} title="The price history did not load" />
  else {
    // Measured from when the answer arrived: a chart already old then has no "now" (adversary r15), and a candle
    // after it has not happened (Codex token r1, 6).
    const saved = chart.data && chart.data !== 'not-on-plan' ? chart.data.staleAt : undefined
    // Candles are closed or open as of when the Worker read them from CoinGecko, a saved copy included (Codex token
    // r3, 4). A Worker that does not say falls back to when the answer arrived.
    const readAt = chart.data && chart.data !== 'not-on-plan' ? chart.data.readAt : undefined
    const at = readAt ?? saved ?? serverTime(chart.dataUpdatedAt)
    // An opening date after the read is impossible (adversary r8): it is not used to cut the week (adversary r41).
    const opened = pool.createdAt && Date.parse(pool.createdAt) <= at ? pool.createdAt : null
    const all = chart.data && chart.data !== 'not-on-plan' ? sincePoolOpened(chart.data, opened) : null
    const candles = all ? closedWeek(all, at) : null
    const s = candles ? chartStats(candles, at, opened) : null
    if (candles && !s && historyGap(candles, at, opened))
      body = (
        <Body muted>
          {`Part of CoinGecko's 7-day history for this pool is missing, so its line and its 7-day high are not shown.`}
        </Body>
      )
    else if (!candles || !s)
      body = <Body muted>Not enough trading in this pool over the last 7 days to show a week.</Body>
    else {
      // The last close and the token's price far apart: the price moved sharply since or one answer is wrong. The week
      // is still shown, with its last close dated, never called the price now (Codex token r1, 12).
      const moved = chartPriceClash(s.last, m.priceUsd)
      const peak = candles.findIndex((x) => x.high === s.high)
      // A pool younger than a week has fewer days, and every line names the days it really covers (adversary r10).
      const week = s.days >= 7
      const span = `${s.days}-day`
      const below =
        s.fromHighPct > -0.05
          ? `at its ${span} high`
          : `${oneDecimal(-Math.abs(s.fromHighPct)).replace(/^-/, '')}% below its ${span} high of ${price(s.high)}`
      const before = s.days - 1 === 1 ? 'the day before' : `the ${s.days - 1} days before`
      const earlier = week ? 'earlier in the week' : before === 'the day before' ? before : `in ${before}`
      const average = week
        ? 'an average day this week'
        : before === 'the day before'
          ? before
          : `an average day of ${before}`
      // The chart is this pool's, so its last 24 h cannot have traded much more than the pool's own 24 h figure: when
      // it did, one of the two is wrong, and the chart's is not shown (adversary r20).
      const clash = pool.volume24h !== null && s.volume24h !== null && s.volume24h > pool.volume24h * 1.5 + 1
      // The 24 hours the volume covers end with the newest closed candle, which is said (Codex token r2, 8).
      const to = `in the 24 hours to ${observedLabel(new Date(s.volumeTo).toISOString())}`
      const vol =
        s.volume24h === null
          ? `CoinGecko's history for this pool misses part of the last 24 h, so its trading then is not shown here.`
          : clash
            ? `CoinGecko's trading figures for this pool disagree, so its last 24 h are not shown here.`
            : s.earlierMissing
              ? `${usd(s.volume24h)} traded ${to}. Part of CoinGecko's history ${earlier} is missing, so there is no average to compare.`
              : s.volumeRatio === null
                ? `${usd(s.volume24h)} traded ${to}, with no trading ${earlier} to compare.`
                : `${usd(s.volume24h)} traded ${to}, ${ratio(s.volumeRatio)} ${average}.`
      // The close is always dated: the price at the top is newer, and a close hours old is not "now" (Codex token
      // r2, 7). With a candle missing the period's high is not known (Codex token r2, 6).
      const head = `Last 4-hour close ${price(s.last)}, in the 4 hours from ${observedLabel(new Date(s.lastAt).toISOString())}${
        s.gapped ? '' : `, ${below}`
      }.`
      body = (
        <Box>
          <SavedNote at={saved} what="This price history is" />
          {s.gapped ? (
            <T color={c.ink2} size={14}>
              {`Part of CoinGecko's ${span} history for this pool is missing, so its line and its ${span} high are not shown.`}
            </T>
          ) : (
            <Spark
              label={`Price over ${s.days} days. ${head}`}
              mark={{ index: peak, value: s.high }}
              values={candles.map((x) => x.close)}
            />
          )}
          <T f="semi" size={16}>
            {head}
          </T>
          {moved ? (
            <T color={c.ink2} size={14}>
              {"The token's price now is far from this close: it moved sharply since, or CoinGecko's figures disagree."}
            </T>
          ) : null}
          <T color={c.ink2} size={14}>
            {vol}
          </T>
          <T color={c.ink3} size={13}>
            {`4-hour closes in the ${pool.name} pool.${week ? '' : ` CoinGecko has ${s.days} days of its history.`}${s.gapped ? '' : ` The ring marks the ${span} high.`}`}
          </T>
          <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
        </Box>
      )
    }
  }
  return <Section title="Last 7 days">{body}</Section>
}

// The top holders the checks may use: none when the last refresh failed, since the section then says so and the
// earlier list is not current (Codex token r2, 1; adversary r34).
const heldOf = <T,>(q: { data: T | 'not-on-plan' | undefined; error: unknown }): T | null =>
  q.error || q.data === undefined || q.data === 'not-on-plan' ? null : q.data
// The top holders the checks compare the summary with: the current list, or after a failed refresh the last list that
// loaded. That one is not shown and cannot pass a check (unlisted below), but a disagreement it showed is not undone by
// a read that failed (Codex token r4, 1).
const comparedOf = <T,>(q: { data: T | 'not-on-plan' | undefined }): T | null =>
  q.data === undefined || q.data === 'not-on-plan' ? null : q.data

// One wallet cannot be worth more than the whole token: such a value is impossible, so it is not shown (adversary r35).
// 1% allowed for the two answers being read at different moments.
const shownValue = (v: number | null, worth: number | null) =>
  v === null || (worth !== null && v > worth * 1.01) ? null : usd(v)

// The top holders did not load (first try or a retry), or the latest answer is incomplete (no wallets, a missing share,
// or fewer wallets than an earlier one named), first answer or not: the summary cannot be checked against them, so the
// holder check is not reported, whatever the summary says: a pass, a warning (Codex token r7, 3) or a disagreement an
// earlier list showed, which a failed or incomplete read does not undo (Codex token r3, 1; r4, 1; r5, 2; r6, 1 and 3).
// An explicit plan refusal is not a failed read: the summary is all there is, and its rows stand.
const unlisted = (cs: Check[], failed: unknown, incomplete = false): Check[] =>
  failed || incomplete
    ? cs.map((x) =>
        !HOLDER_ROWS.includes(x.title) || x.detail === 'CoinGecko did not report this.'
          ? x
          : {
              detail: x.detail.startsWith('CoinGecko’s answers disagree')
                ? failed
                  ? 'The top holders did not load just now, and the last list that did disagreed with CoinGecko’s summary, so this is not reported.'
                  : 'CoinGecko’s latest top holders list is incomplete, and its holder lists disagreed with its summary, so this is not reported.'
                : `${
                    failed
                      ? 'The top holders did not load, so CoinGecko’s top-10 share could not be checked against them.'
                      : 'CoinGecko’s latest top holders list is incomplete (no wallets, a missing share, or fewer wallets than before), so its top-10 share could not be checked against it.'
                  }${x.tone === 'bad' ? ` Its summary says: ${x.detail}` : ''}`,
              title: 'Holder concentration',
              tone: 'unknown',
            },
      )
    : cs

// The market figures could not be updated, so the checks read figures from `at`: liquidity and trading may have
// changed since, and the verdict says when it is from, never "right now" (Codex token r3, 2).
// The same for the safety details and the look-alike search when the Worker served its saved copy of them (Codex token
// r4, 2): the verdict is dated by the oldest answer it reads.
function datedVerdict(v: Verdict, saved: { info?: number; market?: number; search?: number }): Verdict {
  const at = oldest(saved.market, saved.info, saved.search)!
  const parts = [
    saved.market !== undefined ? `the market figures are from ${clock(saved.market)}` : null,
    saved.info !== undefined ? `the safety details are from ${clock(saved.info)}` : null,
    saved.search !== undefined ? `the look-alike search is from ${clock(saved.search)}` : null,
  ].filter((x) => x !== null)
  const said = parts.join(', ').replace(/, ([^,]*)$/, ' and $1')
  const when =
    saved.info === undefined && saved.search === undefined
      ? `The market figures are from ${clock(at)} and could not be updated, so liquidity and trading now are not known.`
      : `${said[0]!.toUpperCase()}${said.slice(1)}. They could not be updated, so what CoinGecko shows now is not known.`
  if (v.tone === 'bad') return { ...v, detail: `${v.detail} ${when}` }
  // The name check's bound stays said (Codex token r2, 2).
  const bounded = v.detail.includes('name check covers only')
  if (v.tone === 'clear')
    return {
      detail: `${when} That does not make it safe${bounded ? ', and the name check covers only the top results of its pool search' : ''}.`,
      title: `No warning signs as of ${clock(at)}`,
      tone: 'unknown',
    }
  return { ...v, detail: `${v.detail} ${when}` }
}

const NOT_ON_PLAN = 'Not available on Sol Brief’s current CoinGecko plan.'

// Figures the Worker served from its saved copy say when they were read, section by section (adversary r29).
function SavedNote({ at, what }: { at: number | undefined; what: string }) {
  return at === undefined ? null : (
    <Body muted>{`${what} from ${clock(at)}: they could not be refreshed just now.`}</Body>
  )
}
const oldest = (...xs: (number | undefined)[]) => {
  const known = xs.filter((x): x is number => x !== undefined)
  return known.length ? Math.min(...known) : undefined
}

// The 10 biggest holders and how the number of holders changed over 30 days.
// The trend waits for the safety details while they load: their holder count can show the history is wrong
// (adversary r19).
function Holders({
  address,
  atLeast,
  count,
  countImpossible,
  countPending,
  top10,
  worth,
}: {
  address: string
  // The fewest holders the safety details' holder shares need (TokenInfo walletsAtLeast), when they say.
  atLeast: number | null
  count: number | null
  // The holder count cannot be true beside the holder shares, so a history that agrees with it is no support either.
  countImpossible: boolean
  countPending: boolean
  // The top 10's share from the safety details: the fewest holders it allows applies to the history's count too.
  top10: number | null
  // What the whole token is worth (fully diluted, else market cap), when the market answer gave it.
  worth: number | null
}) {
  const c = usePalette()
  const top = useTopHolders(address)
  const history = useHolderChart(address)
  const historyAt = !history.error && Array.isArray(history.data) ? history.data.staleAt : undefined
  // Compared with the last list that loaded, also after a failed retry: a count that list contradicted stays out of
  // the trend's headline, as it does in the Market table (adversary r43).
  const held = comparedOf(top)
  const list = held?.holders ?? null
  // The most wallets any answer named, shares or not: an answer that lists fewer does not undo what an earlier one
  // showed (Codex token r5, 2; r7, 1).
  const listedWallets = held ? holderEvidence(held).named : null
  // The same count the Market table leaves out (adversary r15, r33) is not shown as the trend's headline either
  // (Codex token r2, 5).
  const countBad = countImpossible || holderClash(count, listedWallets)
  const problem = !Array.isArray(history.data)
    ? null
    : countBad
      ? 'CoinGecko’s holder count for this token disagrees with its own holder shares, so no trend is shown.'
      : holderHistoryProblem(
          history.data,
          historyAt ?? serverTime(history.dataUpdatedAt),
          count,
          // The history's own count is checked against the same shares and list, whichever answer counts holders
          // (Codex token r3, 5).
          Math.max(atLeast ?? 0, listedWallets ?? 0) || null,
          top10,
        )
  const trend = Array.isArray(history.data) && !problem ? holderTrend(history.data) : null
  const topAt = heldOf(top)?.staleAt
  return (
    <Section title="Holders">
      {/* Above every branch: a saved history can also be the one that disagrees with the holder count. */}
      {history.isPending ? null : <SavedNote at={historyAt} what="The holder history is" />}
      {history.isPending || (countPending && Array.isArray(history.data)) ? (
        <ActivityIndicator color={c.primary} />
      ) : history.error ? (
        <Failed error={history.error} retry={() => void history.refetch()} title="The holder history did not load" />
      ) : history.data === 'not-on-plan' ? (
        <Body muted>{`Holder history: ${NOT_ON_PLAN}`}</Body>
      ) : problem ? (
        <Body muted>{problem}</Body>
      ) : trend && Array.isArray(history.data) ? (
        <Box>
          <Spark
            height={56}
            label={`Holders over ${trend.days} days, from ${trend.from} to ${trend.to}.`}
            values={history.data.map((p) => p.count)}
          />
          <T f="semi" size={16}>
            {`${trend.to.toLocaleString('en-US')} holders, ${
              trend.pct === null
                ? `from ${trend.from.toLocaleString('en-US')}`
                : shown(trend.pct) === 0
                  ? 'about the same'
                  : `${trend.pct > 0 ? 'up' : 'down'} ${oneDecimal(trend.pct).replace(/^-/, '')}%`
            } in ${trend.days === 1 ? '1 day' : `${trend.days} days`}.`}
          </T>
        </Box>
      ) : (
        <Body muted>CoinGecko has no holder history for this token.</Body>
      )}
      {top.isPending ? (
        <ActivityIndicator color={c.primary} />
      ) : top.error ? (
        <Failed error={top.error} retry={() => void top.refetch()} title="The top holders did not load" />
      ) : top.data === 'not-on-plan' ? (
        <Body muted>{`Top holders: ${NOT_ON_PLAN}`}</Body>
      ) : list && list.length ? (
        <Box>
          <SavedNote at={topAt} what="The top holders are" />
          {list.map((h, n) => (
            <View
              key={h.address}
              style={{
                borderBottomColor: c.line,
                borderBottomWidth: n === list.length - 1 ? 0 : 1,
                flexDirection: 'row',
                gap: 10,
                paddingBottom: n === list.length - 1 ? 0 : 10,
              }}
            >
              <T color={c.ink3} f="semi" size={14} style={{ minWidth: 26 }}>{`#${n + 1}`}</T>
              <T selectable size={15} style={{ flex: 1 }}>
                {h.label ? `${h.label} · ${ellipsify(h.address)}` : ellipsify(h.address)}
              </T>
              <T f="semi" size={15}>
                {[h.pct !== null ? share(h.pct) : null, shownValue(h.valueUsd, worth)].filter(Boolean).join(' · ') ||
                  'not reported'}
              </T>
            </View>
          ))}
          <T color={c.ink3} size={13}>
            Exchanges, pools and treasuries count as holders too.
          </T>
        </Box>
      ) : (
        <Body muted>CoinGecko has no holder list for this token.</Body>
      )}
      {(Array.isArray(history.data) && trend) || (list && list.length) ? (
        <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
      ) : null}
    </Section>
  )
}

function Summary({ m }: { m: TokenMarket }) {
  const c = usePalette()
  return (
    <View style={{ gap: 4 }}>
      <T f="button" lh={30} size={26}>{`${m.symbol} · ${m.name}`}</T>
      <T color={c.ink3} selectable size={13}>
        {m.address}
      </T>
      <View style={{ alignItems: 'baseline', flexDirection: 'row', gap: 10, marginTop: 6 }}>
        <T f="big" size={30}>
          {m.priceUsd !== null ? price(m.priceUsd) : 'No price'}
        </T>
        {m.change24h !== null ? (
          <T
            color={shown(m.change24h) < 0 ? TONE.bad : shown(m.change24h) > 0 ? TONE.good : TONE.unknown}
            f="semi"
            size={16}
          >{`${pct(m.change24h)} in 24 h`}</T>
        ) : null}
      </View>
    </View>
  )
}

// The checks built from the safety details (token-report.ts checks), shown as loading while those are on their way.
const INFO_ROWS = ['Mint authority', 'Freeze authority', 'Honeypot check', 'Holder concentration']
// Every title the holder row can have (token-report.ts checks).
const HOLDER_ROWS = [
  'Holder concentration',
  'A few wallets hold all of it',
  'A few wallets hold most of it',
  'Holdings are spread out',
]

function CheckRow({ check, last }: { check: Check & { loading?: boolean }; last: boolean }) {
  const c = usePalette()
  const mark = check.tone === 'bad' ? '!' : check.tone === 'good' ? '✓' : '?'
  return (
    <View
      accessible
      accessibilityLabel={`${check.loading ? 'Loading' : check.tone === 'bad' ? 'Warning' : check.tone === 'good' ? 'Passed' : 'Not reported'}: ${check.title}. ${check.detail}`}
      style={{
        borderBottomColor: c.line,
        borderBottomWidth: last ? 0 : 1,
        flexDirection: 'row',
        gap: 12,
        paddingBottom: last ? 0 : 12,
      }}
    >
      <View
        style={{
          alignItems: 'center',
          backgroundColor: TONE[check.tone],
          borderRadius: 14,
          height: 28,
          justifyContent: 'center',
          width: 28,
        }}
      >
        <T color="#0E0B14" f="button" size={15}>
          {mark}
        </T>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T f="semi" size={16}>
          {check.title}
        </T>
        <T color={c.ink2} lh={20} size={14}>
          {check.detail}
        </T>
      </View>
    </View>
  )
}

function Facts({
  m,
  info,
  now,
  wallets,
}: {
  m: TokenMarket
  info: TokenInfo | null
  now: number
  wallets: number | null
}) {
  const c = usePalette()
  const rows: [string, string][] = []
  if (m.liquidityUsd !== null) rows.push(['Liquidity, all pools', liquidityText(m.liquidityUsd)])
  if (m.volume24h !== null) rows.push(['Traded in 24 h', usd(m.volume24h)])
  if (m.marketCapUsd !== null) rows.push(['Market cap', usd(m.marketCapUsd)])
  if (m.fdvUsd !== null) rows.push(['Fully diluted value', usd(m.fdvUsd)])
  // A count below the wallets listed further down is not shown (adversary r15), nor a count under 1, nor one the
  // answer's own shares make impossible, which the checks also treat as not reported (adversary r22, r33).
  const holders = info?.holders?.count
  if (
    holders !== null &&
    holders !== undefined &&
    holders >= 1 &&
    !holderClash(holders, wallets) &&
    !holderCountImpossible(info?.holders)
  )
    rows.push(['Holders', holders.toLocaleString('en-US')])
  const pools = m.pools.slice(0, 3)
  return (
    <Section title="Market">
      <Box>
        {rows.length ? (
          rows.map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T color={c.ink2} size={15}>
                {k}
              </T>
              <T f="semi" size={15}>
                {v}
              </T>
            </View>
          ))
        ) : (
          <Body muted>CoinGecko reported no market figures for this token.</Body>
        )}
      </Box>
      {pools.length ? (
        <Box>
          <T f="button" size={15}>
            {m.poolsMissing ? 'Some of its pools (CoinGecko did not describe all of them)' : 'Biggest pools'}
          </T>
          {pools.map((p) => (
            <View key={p.address} style={{ gap: 2 }}>
              <T f="semi" size={15}>
                {p.name}
              </T>
              <T color={c.ink3} size={13}>
                {[
                  p.reserveUsd !== null ? `${usd(p.reserveUsd)} in the pool` : null,
                  p.volume24h !== null ? `${usd(p.volume24h)} traded in 24 h` : null,
                  // A date after now is refused here as in the pool age check (adversary r8).
                  p.createdAt && Date.parse(p.createdAt) <= now ? `opened ${p.createdAt.slice(0, 10)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </T>
            </View>
          ))}
        </Box>
      ) : null}
    </Section>
  )
}

function Failed({ error, retry, title }: { error: Error; retry: () => void; title: string }) {
  return (
    <View style={{ gap: 10 }}>
      <Notice body={error.message} title={error instanceof Busy ? 'Busy right now' : title} tone="bad" />
      <MainButton kind="quiet" label="Try again" onPress={retry} />
    </View>
  )
}
