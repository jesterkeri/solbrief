import * as Linking from 'expo-linking'
import { router } from 'expo-router'
import { ActivityIndicator, Alert, Image, ScrollView, View } from 'react-native'

import { BriefTeamResponse } from '@/features/brief/brief-team-response'
import { describeEvent, observedLabel, waitedLine } from '@/features/brief/data/describe-event'
import { useBriefEvent } from '@/features/brief/data/use-brief-event'
import { useLastTap } from '@/features/brief/push/last-tap'
import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import {
  BackButton,
  Backdrop,
  Body,
  Box,
  CARD,
  Chip,
  gradient,
  INK,
  LILAC,
  MainButton,
  Notice,
  Section,
  Sticker,
  T,
  TokenLogo,
  useInsets,
  usePalette,
} from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { eventArt, eventLook } from '@/features/brief/ui/event-look'
import { Motif } from '@/features/brief/ui/icons'
import { useUpdateCardSpace } from '@/features/shell/data-access/use-update-card-space'

const UNKNOWN: Record<string, string> = {
  liquidity_withdrawal: 'Who owns the wallet, or why it withdrew. Whether more withdrawals will follow.',
  price_move: 'Why it moved, or whether it keeps moving.',
}

function open(url: string) {
  Linking.openURL(url).catch((e: unknown) =>
    Alert.alert('Could not open the link', e instanceof Error ? e.message : String(e)),
  )
}

// The event page: what was observed, why it is in your brief, what waited, and the team response.
export function BriefFeatureEvent({ eventId }: { eventId: string | undefined }) {
  const c = usePalette()
  const insets = useInsets()
  // Room for the update card, which floats over this page too (adversary updates r13).
  const { space } = useUpdateCardSpace()
  const valid = isValidEventId(eventId)
  const { item, brief, briefState, loading, error, retry, at } = useBriefEvent(valid ? eventId : undefined)
  const tapped = useLastTap()
  const goBack = () => (router.canGoBack() ? router.back() : router.navigate('/'))
  const top = Math.max(insets.top, 24) + 8

  const page = (children: React.ReactNode) => (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop />
      <ScrollView contentContainerStyle={{ gap: 22, padding: 20, paddingBottom: Math.max(20, space), paddingTop: top }}>
        <BackButton color={c.ink} fill={c.chip} onPress={goBack} />
        {children}
      </ScrollView>
    </View>
  )

  if (!valid) return page(<Notice body="This link does not name a valid event." title="Event not found" tone="bad" />)
  if (loading) return page(<ActivityIndicator color={c.primary} />)
  if (!item || !brief) {
    return page(
      <>
        <Notice
          body={error ? error.message : 'Our server has no such event.'}
          title="We could not find this event"
          tone={error ? 'bad' : 'plain'}
        />
        {error && retry ? <MainButton kind="quiet" label="Try again" onPress={retry} /> : null}
      </>,
    )
  }

  const e = item.event
  // The time of the read the event's facts come from, so its deadline is counted from that read (Codex discover r5, 2).
  const v = describeEvent(e, new Date(at ?? brief.now))
  // "What waited" describes the event ranked right after the push (backend/src/ranker.ts rank(): the
  // runner-up is the next in the feed), so CoinGecko data can appear on this page through it too. Each
  // source is credited beside the data it gave: the event's own under its details, the runner-up's in
  // its box (CoinGecko attribution guide: close to the data, never on another provider's data).
  const waited = item.push && brief.runnerUp ? brief.items[brief.items.indexOf(item) + 1] : undefined
  const waitedCoinGecko = !brief.sample && waited?.event.evidence.source === 'coingecko'
  const ownCoinGecko = !brief.sample && e.evidence.source === 'coingecko'
  const token = e.subject.token
  // An alert can be about another event than Today's one (Codex alerts r3 F6). The page knows that the alert came, not
  // why that event was picked, so it only says that the two can differ (Codex final r1 F4).
  const alertAfterTodays = !item.push && brief.items.some((x) => x.push) && tapped?.eventId === JSON.stringify(e.id)
  const look = eventLook(e)
  // Purple and white for today's one and for pulled liquidity, the colour of its kind for the rest.
  const purple = item.push || look.colour === 'purple'
  const ink = purple ? '#FFFFFF' : INK
  const onCard = purple ? 'dark' : 'light'
  const action = v.link ?? v.proof
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop />
      <ScrollView
        contentContainerStyle={{ paddingBottom: Math.max(action ? 24 : 40 + insets.bottom, space) }}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
      >
        <View
          style={[
            gradient(180, CARD[purple ? 'purple' : look.colour]),
            {
              borderBottomLeftRadius: 34,
              borderBottomRightRadius: 34,
              gap: 14,
              overflow: 'hidden',
              paddingBottom: 46,
              paddingHorizontal: 20,
              paddingTop: top,
            },
          ]}
        >
          <Motif color={ink} name={look.motif} opacity={purple ? 0.35 : 0.16} />
          <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }}>
            <BackButton color={ink} fill={purple ? 'rgba(255,255,255,0.18)' : 'rgba(14,11,20,0.14)'} onPress={goBack} />
            {brief.sample ? <Sticker label="Sample" style={{ alignSelf: 'center' }} turn={3} /> : null}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Chip label={item.push ? "Today's one" : v.kind} onCard={onCard} tone={item.push ? 'lead' : 'plain'} />
            <Chip label={`Observed ${observedLabel(e.observedAt)}`} onCard={onCard} />
            {v.chips.map((x) => (
              <Chip key={x} label={x} onCard={onCard} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            <T accessibilityRole="header" color={ink} f="big" lh={35} size={32} style={{ flex: 1 }}>
              {v.title}
            </T>
            {v.market && token ? (
              <TokenLogo ring size={74} symbol={token} />
            ) : (
              <Image accessible={false} source={eventArt(e)} style={{ height: 84, width: 84 }} />
            )}
          </View>
        </View>

        <View style={{ gap: 28, paddingHorizontal: 20, paddingTop: 26 }}>
          {item.reasons.length ? (
            <Section title={item.push ? 'Why this is your one' : 'Why it is in your brief'}>
              {item.reasons.map((r) => (
                <Body key={r}>{r}</Body>
              ))}
              {alertAfterTodays ? (
                <Body muted>
                  {
                    "You got an alert about this event. Today's one in your brief is another event now. An alert never repeats and your brief keeps changing, so the two can differ."
                  }
                </Body>
              ) : null}
            </Section>
          ) : briefState === 'loading' ? (
            <Section title="Checking your brief">
              <Body>This is the event itself. Why it matters to you shows here once your brief has loaded.</Body>
            </Section>
          ) : briefState === 'failed' ? (
            <Section title="We could not load your brief">
              <Body>This is the event itself. We cannot say now whether it is in your brief.</Body>
              {retry ? <MainButton kind="quiet" label="Try again" onPress={retry} /> : null}
            </Section>
          ) : (
            // "Not", not "No longer": an event opened from Discover may never have been in it (Codex discover r5, 7).
            <Section title="Not in your brief">
              <Body>
                Your brief does not have this event now. It may never have matched your answers, or it left because it
                is too old, its deadline has passed, or your answers changed.
              </Body>
            </Section>
          )}

          {item.push && brief.runnerUp ? (
            <Section title="What waited">
              <View testID="what-waited">
                <Box>
                  <Body>{waitedLine(brief.runnerUp)}</Body>
                  {waitedCoinGecko ? <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} /> : null}
                </Box>
              </View>
            </Section>
          ) : null}

          <Section title="Details">
            <View>
              {v.details.map((d, n) => (
                <View
                  key={d.label}
                  style={{
                    borderTopColor: c.line,
                    borderTopWidth: n ? 1 : 0,
                    flexDirection: 'row',
                    gap: 14,
                    justifyContent: 'space-between',
                    paddingVertical: 14,
                  }}
                >
                  <T color={c.ink2} f="semi" lh={20} size={14} style={{ flexShrink: 0 }}>
                    {d.label}
                  </T>
                  <T f="bold" lh={20} selectable size={15} style={{ flexShrink: 1, textAlign: 'right' }}>
                    {d.value}
                  </T>
                </View>
              ))}
            </View>
            {ownCoinGecko ? (
              <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
            ) : (
              <T color={c.ink3} size={13}>
                {brief.sample ? 'Sample event for Demo replay, not live data.' : `${v.source}.`}
              </T>
            )}
          </Section>

          {UNKNOWN[e.type] ? (
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  alignItems: 'center',
                  backgroundColor: LILAC,
                  borderRadius: 13,
                  height: 26,
                  justifyContent: 'center',
                  width: 26,
                }}
              >
                <T color={INK} f="bold" size={14}>
                  ?
                </T>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <T accessibilityRole="header" f="bold" lh={24} size={15}>
                  {"What we don't know"}
                </T>
                <Body>{UNKNOWN[e.type]}</Body>
              </View>
            </View>
          ) : null}

          {v.market ? <BriefTeamResponse eventId={e.id} team={token} /> : null}
          {v.link && v.proof ? (
            <MainButton icon="external" kind="quiet" label={v.proof.label} onPress={() => open(v.proof!.url)} />
          ) : null}
        </View>
      </ScrollView>
      {/* Under the list, not over it: however tall large text makes this, it covers nothing. */}
      {action ? (
        <View
          style={{
            backgroundColor: c.bg,
            paddingBottom: Math.max(insets.bottom, 12) + 10,
            paddingHorizontal: 20,
            paddingTop: 12,
          }}
        >
          <MainButton kind="light" label={action.label} onPress={() => open(action.url)} />
        </View>
      ) : null}
    </View>
  )
}
