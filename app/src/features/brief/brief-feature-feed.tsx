import { router } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Image, Pressable, RefreshControl, View } from 'react-native'

import { BriefFeatureSetup } from '@/features/brief/brief-feature-setup'
import { useBrief } from '@/features/brief/data/brief-api'
import type { Brief, BriefItem } from '@/features/brief/data/brief-types'
import { describeEvent, observedLabel } from '@/features/brief/data/describe-event'
import { briefQuery } from '@/features/brief/data/profile'
import { usePrices } from '@/features/brief/data/prices-api'
import { $replay, useEditing, useProfile, useReplay } from '@/features/brief/data/profile-store'
import { AlertsOffer } from '@/features/brief/ui/alerts-offer'
import { ART } from '@/features/brief/ui/art'
import {
  Body,
  Box,
  CARD,
  Chip,
  gradient,
  Heading,
  INK,
  MainButton,
  Notice,
  Screen,
  Section,
  Sticker,
  T,
  TokenLogo,
  usePalette,
} from '@/features/brief/ui/brief-ui'
import { CoinGeckoCredit } from '@/features/brief/ui/coingecko-credit'
import { Deck } from '@/features/brief/ui/deck'
import { eventArt, eventLook } from '@/features/brief/ui/event-look'
import { Icon, Motif } from '@/features/brief/ui/icons'
import { TokenPrices } from '@/features/brief/ui/token-prices'

function openEvent(id: string) {
  router.navigate({ params: { id }, pathname: '/event/[id]' })
}

// One event as a coloured card: purple for today's one, the colour of its kind for the rest. `big` is the deck's size.
function EventCard({ item, brief, big }: { item: BriefItem; brief: Brief; big?: boolean }) {
  const c = usePalette()
  const v = describeEvent(item.event, new Date(brief.now))
  const look = eventLook(item.event)
  const art = eventArt(item.event)
  const token = v.market ? item.event.subject.token : undefined
  // White on purple, dark on the others. Plain white for the small text too: any softer is hard to read there.
  const purple = item.push || look.colour === 'purple'
  const ink = purple ? '#FFFFFF' : INK
  const ink2 = purple ? '#FFFFFF' : 'rgba(14,11,20,0.76)'
  const size = big ? 88 : 60
  // Today's events show the time; older ones keep their date too.
  const label = observedLabel(item.event.observedAt)
  const today = observedLabel(brief.now).split(', ')[1]
  const time = label.endsWith(`, ${today}`) ? label.split(', ')[0] : label
  // The credit sits under the card, outside its button: inside it, TalkBack merges the link into the card
  // and a double tap opens the event instead (adversary cgattr r3).
  const credit = !brief.sample && item.event.evidence.source === 'coingecko'
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityHint="Opens the evidence for this event."
        accessibilityRole="button"
        onPress={() => openEvent(item.event.id)}
        style={({ pressed }) => [
          gradient(135, CARD[purple ? 'purple' : look.colour]),
          {
            borderColor: INK,
            borderRadius: 30,
            borderWidth: 2.5,
            elevation: 6,
            gap: big ? 14 : 10,
            minHeight: big ? 300 : 168,
            opacity: pressed ? 0.9 : 1,
            overflow: 'hidden',
            padding: 18,
            transform: [{ scale: pressed ? 0.985 : 1 }],
          },
        ]}
      >
        <Motif color={ink} name={look.motif} opacity={big ? 0.45 : 0.16} />
        <View style={{ alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label={item.push ? "Today's one" : v.kind} onCard="light" tone={item.push ? 'lead' : 'plain'} />
          {brief.sample ? <Sticker label="Sample" /> : null}
          <View style={{ flex: 1 }} />
          <Chip label={time ?? ''} onCard="light" tone={item.push ? 'lead' : 'plain'} />
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1, gap: 8 }}>
            <T color={ink} f="button" lh={big ? 29 : 25} size={big ? 24 : 19}>
              {v.title}
            </T>
            <T color={ink2} lh={20} size={14}>
              {item.reasons.join(' ')}
            </T>
          </View>
          {token ? (
            <TokenLogo ring size={size} symbol={token} />
          ) : (
            <Image accessible={false} source={art} style={{ height: size + 12, width: size + 12 }} />
          )}
        </View>
        {v.chips.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {v.chips.map((x) => (
              <Chip key={x} label={x} onCard={purple ? 'dark' : 'light'} />
            ))}
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {big ? (
          <View
            style={{
              alignItems: 'center',
              alignSelf: 'flex-start',
              backgroundColor: '#FFFFFF',
              borderColor: INK,
              borderRadius: 999,
              borderWidth: 2,
              flexDirection: 'row',
              gap: 10,
              minHeight: 46,
              paddingHorizontal: 18,
            }}
          >
            <T color={INK} f="button" size={15}>
              See the evidence
            </T>
            <Icon color={INK} name="arrow" size={18} />
          </View>
        ) : (
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
            <T color={ink} f="button" size={14}>
              Details
            </T>
            <Icon color={ink} name="arrow" size={16} />
          </View>
        )}
      </Pressable>
      {credit ? <CoinGeckoCredit style={{ color: c.ink3, fontSize: 13, paddingHorizontal: 4 }} /> : null}
    </View>
  )
}

export function BriefFeatureFeed() {
  const c = usePalette()
  const profile = useProfile()
  const editing = useEditing()
  const replay = useReplay()
  const query = replay ? replay.query : briefQuery(profile)
  const brief = useBrief(query, !!replay, profile.done || !!replay)

  // Live prices of the tokens this person follows; Demo replay has none (its events are samples).
  const tokens = !replay && profile.done && profile.watch.market ? profile.tokens : []
  const prices = usePrices(tokens.length > 0)
  // Pulled down to refresh: busy until everything asked for is in.
  const [pulling, setPulling] = useState(false)

  if ((!profile.done || editing) && !replay) return <BriefFeatureSetup />

  const b = brief.data
  const lead = b?.items.find((i) => i.push)
  const rest = b?.items.filter((i) => !i.push) ?? []

  return (
    <Screen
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
    >
      {replay ? (
        <Box>
          <T f="button" size={15}>{`Demo replay: ${replay.title}`}</T>
          <Body>Sample events of 11 Dec, ranked by the real engine on a fixed clock: 14:05 UTC, 11 Dec.</Body>
          <MainButton kind="quiet" label="Exit replay" onPress={() => $replay.set(null)} />
        </Box>
      ) : null}

      <Heading
        dim={!replay && profile.name.trim() ? `Your brief, ${profile.name.trim()}` : 'Your brief'}
        title={!b ? undefined : lead ? 'One thing today.' : 'Quiet today.'}
      />

      {brief.isPending ? <ActivityIndicator color={c.primary} size="large" /> : null}
      {brief.error ? (
        <View style={{ gap: 10 }}>
          <Notice body={brief.error.message} title="We could not load your brief" tone="bad" />
          <MainButton busy={brief.isFetching} kind="quiet" label="Try again" onPress={() => void brief.refetch()} />
        </View>
      ) : null}

      {b && lead ? (
        <Deck
          items={[lead, ...rest]}
          key={`${query} ${lead.event.id}`}
          render={(item) => <EventCard big brief={b} item={item} />}
        />
      ) : null}
      {b && !lead && !brief.isPending ? (
        <Box>
          <Image accessible={false} source={ART.bell} style={{ height: 88, marginBottom: -8, width: 88 }} />
          <T f="button" lh={27} size={21}>
            Nothing needed you today
          </T>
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

      {!replay ? (
        <MainButton
          icon="arrow"
          kind="quiet"
          label="Check a token before you buy"
          onPress={() => router.navigate('/token')}
        />
      ) : null}

      {b && !replay ? <AlertsOffer /> : null}

      {b && rest.length ? (
        <Section title={lead ? 'Also in your brief' : 'What happened'}>
          {rest.map((item) => (
            <EventCard brief={b} item={item} key={item.event.id} />
          ))}
        </Section>
      ) : null}

      {b?.sample ? (
        <T color={c.ink3} size={13}>
          Sample events.
        </T>
      ) : null}
    </Screen>
  )
}
