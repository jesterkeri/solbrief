import Ionicons from '@expo/vector-icons/Ionicons'
import * as Linking from 'expo-linking'
import { router } from 'expo-router'
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native'

import { BriefTeamResponse } from '@/features/brief/brief-team-response'
import { describeEvent, observedLabel, waitedLine } from '@/features/brief/data/describe-event'
import { useBriefEvent } from '@/features/brief/data/use-brief-event'
import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import { Body, Box, Chip, MainButton, Notice, Section, usePalette } from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'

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
  const valid = isValidEventId(eventId)
  const { item, brief, loading, error, retry } = useBriefEvent(valid ? eventId : undefined)

  const back = (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      hitSlop={12}
      onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))}
      style={{ alignSelf: 'flex-start', paddingVertical: 6 }}
    >
      <Ionicons color={c.ink} name="arrow-back" size={26} />
    </Pressable>
  )

  const page = (children: React.ReactNode) => (
    <ScrollView
      contentContainerStyle={{ gap: 22, padding: 20, paddingBottom: 48, paddingTop: 52 }}
      style={{ backgroundColor: c.bg, flex: 1 }}
    >
      {back}
      {children}
    </ScrollView>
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
        {error && retry ? <MainButton label="Try again" onPress={retry} /> : null}
      </>,
    )
  }

  const e = item.event
  const v = describeEvent(e, new Date(brief.now))
  // "What waited" describes the event ranked right after the push (backend/src/ranker.ts rank(): the
  // runner-up is the next in the feed), so CoinGecko data can appear on this page through it too. Each
  // source is credited beside the data it gave: the event's own under its details, the runner-up's in
  // its box (CoinGecko attribution guide: close to the data, never on another provider's data).
  const waited = item.push && brief.runnerUp ? brief.items[brief.items.indexOf(item) + 1] : undefined
  const waitedCoinGecko = !brief.sample && waited?.event.evidence.source === 'coingecko'
  const ownCoinGecko = !brief.sample && e.evidence.source === 'coingecko'
  const token = e.subject.token
  return page(
    <>
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {brief.sample ? <Chip label="Sample" /> : null}
          <Chip label={item.push ? "Today's one" : v.kind} tone={item.push ? 'lead' : 'plain'} />
          {v.chips.map((x) => (
            <Chip key={x} label={x} />
          ))}
        </View>
        <Text style={{ color: c.ink3, fontSize: 14 }}>{`Observed ${observedLabel(e.observedAt)}`}</Text>
        <Text
          accessibilityRole="header"
          style={{ color: c.ink, fontSize: 30, fontWeight: '900', letterSpacing: -0.4, lineHeight: 34 }}
        >
          {v.title}
        </Text>
      </View>

      {item.reasons.length ? (
        <Section title={item.push ? 'Why this is your one' : 'Why it is in your brief'}>
          {item.reasons.map((r) => (
            <Body key={r}>{r}</Body>
          ))}
        </Section>
      ) : (
        <Section title="No longer in your brief">
          <Body>
            Events leave it when they are too old, when their deadline has passed, or when your answers change.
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
        <Box>
          {v.details.map((d) => (
            <View key={d.label} style={{ flexDirection: 'row', gap: 12, justifyContent: 'space-between' }}>
              <Text style={{ color: c.ink3, flexShrink: 0, fontSize: 14 }}>{d.label}</Text>
              <Text
                selectable
                style={{ color: c.ink, flexShrink: 1, fontSize: 14, fontWeight: '700', textAlign: 'right' }}
              >
                {d.value}
              </Text>
            </View>
          ))}
        </Box>
        {ownCoinGecko ? (
          <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13 }} />
        ) : (
          <Text style={{ color: c.ink3, fontSize: 13 }}>
            {brief.sample ? 'Sample event for Demo replay, not live data.' : `${v.source}.`}
          </Text>
        )}
      </Section>

      {UNKNOWN[e.type] ? (
        <Section title="What we don't know">
          <Body muted>{UNKNOWN[e.type]}</Body>
        </Section>
      ) : null}

      {v.market ? <BriefTeamResponse eventId={e.id} team={token} /> : null}

      <View style={{ gap: 10 }}>
        {v.proof ? <MainButton kind="quiet" label={v.proof.label} onPress={() => open(v.proof!.url)} /> : null}
        {v.link ? <MainButton label={v.link.label} onPress={() => open(v.link!.url)} /> : null}
      </View>
    </>,
  )
}
