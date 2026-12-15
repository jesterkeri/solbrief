import { router } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { BriefFeatureSetup } from '@/features/brief/brief-feature-setup'
import { useBrief } from '@/features/brief/data/brief-api'
import type { Brief, BriefItem } from '@/features/brief/data/brief-types'
import { describeEvent, observedLabel } from '@/features/brief/data/describe-event'
import { briefQuery } from '@/features/brief/data/profile'
import { usePrices } from '@/features/brief/data/prices-api'
import { $replay, useProfile, useReplay } from '@/features/brief/data/profile-store'
import { AlertsOffer } from '@/features/brief/ui/alerts-offer'
import { Body, Box, Chip, Heading, MainButton, Notice, Section, usePalette } from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { TokenPrices } from '@/features/brief/ui/token-prices'

function openEvent(id: string) {
  router.navigate({ params: { id }, pathname: '/event/[id]' })
}

function EventCard({ item, brief, lead }: { item: BriefItem; brief: Brief; lead?: boolean }) {
  const c = usePalette()
  const v = describeEvent(item.event, new Date(brief.now))
  // Today's events show the time; older ones keep their date too.
  const label = observedLabel(item.event.observedAt)
  const today = observedLabel(brief.now).split(', ')[1]
  const time = label.endsWith(`, ${today}`) ? label.split(', ')[0] : label
  // The credit sits under the card, outside its button: inside it, TalkBack merges the link into the card
  // and a double tap opens the event instead (adversary cgattr r3).
  const credit = !brief.sample && item.event.evidence.source === 'coingecko'
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityHint="Opens the evidence for this event."
        accessibilityRole="button"
        onPress={() => openEvent(item.event.id)}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.99 : 1 }] })}
      >
        <Box tone={lead ? 'lead' : 'surf'}>
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between' }}>
            <Chip label={lead ? "Today's one" : v.kind} tone={lead ? 'lead' : 'plain'} />
            <Text style={{ color: c.ink3, fontSize: 13 }}>{time}</Text>
          </View>
          <Text style={{ color: c.ink, fontSize: lead ? 24 : 19, fontWeight: '900', lineHeight: lead ? 29 : 24 }}>
            {v.title}
          </Text>
          {v.chips.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {v.chips.map((x) => (
                <Chip key={x} label={x} />
              ))}
            </View>
          ) : null}
          <Body>{item.reasons.join(' ')}</Body>
          <Text style={{ color: c.primary, fontSize: 15, fontWeight: '800' }}>
            {lead ? 'See the evidence  →' : 'Details  →'}
          </Text>
        </Box>
      </Pressable>
      {credit ? <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13, paddingHorizontal: 4 }} /> : null}
    </View>
  )
}

export function BriefFeatureFeed() {
  const c = usePalette()
  const profile = useProfile()
  const replay = useReplay()
  const query = replay ? replay.query : briefQuery(profile)
  const brief = useBrief(query, !!replay, profile.done || !!replay)

  // Live prices of the tokens this person follows; Demo replay has none (its events are samples).
  const tokens = !replay && profile.done && profile.watch.market ? profile.tokens : []
  const prices = usePrices(tokens.length > 0)
  // Pulled down to refresh: busy until everything asked for is in.
  const [pulling, setPulling] = useState(false)

  if (!profile.done && !replay) return <BriefFeatureSetup />

  const b = brief.data
  const lead = b?.items.find((i) => i.push)
  const rest = b?.items.filter((i) => !i.push) ?? []

  return (
    <ScrollView
      contentContainerStyle={{ gap: 22, padding: 20, paddingBottom: 48, paddingTop: 56 }}
      refreshControl={
        replay ? undefined : (
          <RefreshControl
            onRefresh={() => {
              setPulling(true)
              void Promise.all([brief.refetch(), tokens.length ? prices.refetch() : null]).finally(() =>
                setPulling(false),
              )
            }}
            refreshing={pulling}
            tintColor={c.primary}
          />
        )
      }
      style={{ backgroundColor: c.bg, flex: 1 }}
    >
      {replay ? (
        <Box tone="lead">
          <Text style={{ color: c.ink, fontSize: 15, fontWeight: '800' }}>{`Demo replay: ${replay.title}`}</Text>
          <Body>Sample events of 11 Dec, ranked by the real engine on a fixed clock: 14:05 UTC, 11 Dec.</Body>
          <MainButton kind="quiet" label="Exit replay" onPress={() => $replay.set(null)} />
        </Box>
      ) : null}

      <Heading
        sub={!b ? undefined : lead ? 'One thing today.' : 'Quiet today.'}
        title={!replay && profile.name.trim() ? `Your brief, ${profile.name.trim()}` : 'Your brief'}
      />

      {brief.isPending ? <ActivityIndicator color={c.primary} size="large" /> : null}
      {brief.error ? (
        <View style={{ gap: 10 }}>
          <Notice body={brief.error.message} title="We could not load your brief" tone="bad" />
          <MainButton kind="quiet" label="Try again" onPress={() => void brief.refetch()} />
        </View>
      ) : null}

      {b && lead ? <EventCard brief={b} item={lead} lead /> : null}
      {b && !lead && !brief.isPending ? (
        <Box>
          <Text style={{ color: c.ink, fontSize: 21, fontWeight: '900' }}>Nothing needed you today</Text>
          <Body>
            {rest.length
              ? `${rest.length} ${rest.length === 1 ? 'thing' : 'things'} happened. None crossed your line.`
              : replay
                ? 'No event in this sample fits this person.'
                : 'Nothing that fits you has come in yet.'}
          </Body>
        </Box>
      ) : null}

      {tokens.length ? <TokenPrices prices={prices} tokens={tokens} /> : null}

      {b && !replay ? <AlertsOffer /> : null}

      {b && rest.length ? (
        <Section title={lead ? 'Also in your brief' : 'What happened'}>
          {rest.map((item) => (
            <EventCard brief={b} item={item} key={item.event.id} />
          ))}
        </Section>
      ) : null}

      {b?.sample ? <Text style={{ color: c.ink3, fontSize: 13 }}>Sample events.</Text> : null}
    </ScrollView>
  )
}
