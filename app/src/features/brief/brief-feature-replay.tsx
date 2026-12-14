import { router } from 'expo-router'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'

import { REPLAY_PERSONAS, type ReplayPersona } from '@/features/brief/data/profile'
import { $replay } from '@/features/brief/data/profile-store'
import { Body, Box, Heading, MainButton, Section, Toggle, usePalette } from '@/features/brief/ui/brief-ui'

const BATCH = [
  ['08:30', 'Solana Kit 3.0 is out'],
  ['09:15', 'Video bounty, 1,500 USDC, region Nigeria'],
  ['11:40', 'BONK is up 18%'],
  ['14:02', '$1.2M pulled from a JUP pool'],
]

// Demo replay (app card MUST): the same four sample events of 11 Dec, ranked by the real backend engine
// on a fixed clock, so judges get the same result on any day.
export function BriefFeatureReplay() {
  const c = usePalette()
  const [who, setWho] = useState<ReplayPersona>(REPLAY_PERSONAS[0])
  return (
    <ScrollView
      contentContainerStyle={{ gap: 22, padding: 20, paddingBottom: 48 }}
      style={{ backgroundColor: c.bg, flex: 1 }}
    >
      <Heading
        sub="Replays the same four sample events from 11 Dec on a fixed clock, so you get the same result on any day."
        title="Demo replay"
      />
      <Section title="The batch">
        <Box>
          {BATCH.map(([t, s]) => (
            <View key={t} style={{ flexDirection: 'row', gap: 12 }}>
              <Text style={{ color: c.ink3, fontSize: 14, fontVariant: ['tabular-nums'] }}>{t}</Text>
              <Text style={{ color: c.ink, flexShrink: 1, fontSize: 14, fontWeight: '700' }}>{s}</Text>
            </View>
          ))}
        </Box>
      </Section>
      <Section title="Replay for someone who watches">
        {REPLAY_PERSONAS.map((p) => (
          <Toggle key={p.id} label={p.title} on={who.id === p.id} onPress={() => setWho(p)} sub={p.sub} />
        ))}
      </Section>
      <Body muted>Sample events, not live data. Your own brief is not changed.</Body>
      <MainButton
        label="Start replay"
        onPress={() => {
          $replay.set(who)
          router.navigate('/')
        }}
      />
    </ScrollView>
  )
}
