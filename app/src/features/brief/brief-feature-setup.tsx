import { useState } from 'react'
import { ScrollView, Text, TextInput, View } from 'react-native'

import {
  EMPTY_PROFILE,
  MAX_SIGNUP_TOKENS,
  REGIONS,
  SDK_CHIPS,
  SKILL_CHIPS,
  STARTER_TOKENS,
  type Profile,
} from '@/features/brief/data/profile'
import { saveProfile, useProfile } from '@/features/brief/data/profile-store'
import { Body, Box, Heading, MainButton, Toggle, usePalette } from '@/features/brief/ui/brief-ui'

type Step = 'intro' | 'how' | 'name' | 'watch' | 'tokens' | 'skills' | 'where' | 'repo'

// The order of ONBOARDING_FLOW.md v4: steps for a group show only if that group was ticked. The notify
// step is left out: alerts are offered on the first brief instead (ui/alerts-offer.tsx), where the user can
// see what one would carry.
function stepsFor(p: Profile): Step[] {
  return [
    'intro',
    'how',
    'name',
    'watch',
    ...(p.watch.market ? (['tokens'] as Step[]) : []),
    ...(p.watch.work ? (['skills', 'where'] as Step[]) : []),
    ...(p.watch.dev ? (['repo'] as Step[]) : []),
  ]
}

const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

export function BriefFeatureSetup() {
  const c = usePalette()
  const saved = useProfile()
  // Start setup again keeps the earlier answers, so editing one thing is quick.
  const [p, setP] = useState<Profile>({ ...EMPTY_PROFILE, ...saved, done: false })
  const [step, setStep] = useState<Step>('intro')
  const steps = stepsFor(p)
  const i = Math.max(0, steps.indexOf(step))
  const next = () => setStep(steps[Math.min(i + 1, steps.length - 1)]!)
  const back = () => setStep(steps[Math.max(i - 1, 0)]!)
  const finish = () => saveProfile({ ...p, done: true })

  const nothingPicked = !p.watch.market && !p.watch.work && !p.watch.dev
  const body: Record<Step, { title: string; sub?: string; content?: React.ReactNode; can?: boolean }> = {
    how: {
      content: (
        <View style={{ gap: 12 }}>
          {[
            ['We watch', 'Your tokens, work and code.'],
            ['We pick one', 'Only the one that matters.'],
            ['We say why', 'And what waited.'],
          ].map(([t, s]) => (
            <Box key={t}>
              <Text style={{ color: c.ink, fontSize: 20, fontWeight: '900' }}>{t}</Text>
              <Body>{s}</Body>
            </Box>
          ))}
        </View>
      ),
      title: "Here's how it works",
    },
    intro: {
      content: (
        <View style={{ gap: 8 }}>
          <Text style={{ color: c.primary, fontSize: 14, fontWeight: '800' }}>DEVNET</Text>
          <Body>One thing at a time that matters to you, and why. Only Solana.</Body>
        </View>
      ),
      title: 'Sol Brief',
    },
    name: {
      content: (
        <View style={{ gap: 8 }}>
          <TextInput
            accessibilityLabel="Your name"
            autoCapitalize="words"
            maxLength={40}
            onChangeText={(name) => setP({ ...p, name })}
            placeholder="Your name"
            placeholderTextColor={c.ink3}
            style={{ borderColor: c.line, borderRadius: 16, borderWidth: 1, color: c.ink, fontSize: 18, padding: 16 }}
            value={p.name}
          />
          <Body muted>Stays on this phone. Change it any time in Settings.</Body>
        </View>
      ),
      sub: 'Optional. Your brief opens with it.',
      title: 'What should we call you?',
    },
    repo: {
      can: Object.keys(p.packages).length > 0,
      content: (
        <View style={{ gap: 10 }}>
          {SDK_CHIPS.map((s) => {
            const on = p.packages[s.pkg] !== undefined
            return (
              <View key={s.pkg} style={{ gap: 6 }}>
                <Toggle
                  label={s.label}
                  on={on}
                  onPress={() => {
                    const packages = { ...p.packages }
                    if (on) delete packages[s.pkg]
                    else packages[s.pkg] = s.major
                    setP({ ...p, packages })
                  }}
                  sub={on ? `Your repo is on ${s.pkg} ${p.packages[s.pkg]}.x` : s.pkg}
                />
                {on ? (
                  <View style={{ flexDirection: 'row', gap: 8, paddingLeft: 8 }}>
                    {[0, 1, 2, 3].map((m) => (
                      <Toggle
                        key={m}
                        label={`${m}.x`}
                        on={p.packages[s.pkg] === m}
                        onPress={() => setP({ ...p, packages: { ...p.packages, [s.pkg]: m } })}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            )
          })}
        </View>
      ),
      sub: 'Your brief tells you when one gets a new major version.',
      title: 'Which SDKs do you use?',
    },
    skills: {
      can: p.skills.length > 0,
      content: (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SKILL_CHIPS.map((s) => (
            <Toggle
              key={s.label}
              label={s.label}
              on={p.skills.includes(s.label)}
              onPress={() => setP({ ...p, skills: toggle(p.skills, s.label) })}
            />
          ))}
        </View>
      ),
      sub: 'We match bounties, projects and hackathons on Superteam Earn to these.',
      title: 'What kind of work do you do?',
    },
    tokens: {
      can: p.tokens.length > 0,
      content: (
        <View style={{ gap: 10 }}>
          <Text
            style={{ color: c.ink3, fontSize: 14 }}
          >{`${p.tokens.length} of ${MAX_SIGNUP_TOKENS}${p.tokens.length >= MAX_SIGNUP_TOKENS ? '. Untick one to pick another.' : ''}`}</Text>
          {STARTER_TOKENS.map((t) => (
            <Toggle
              disabled={p.tokens.length >= MAX_SIGNUP_TOKENS && !p.tokens.includes(t.symbol)}
              key={t.symbol}
              label={t.symbol}
              on={p.tokens.includes(t.symbol)}
              onPress={() => setP({ ...p, tokens: toggle(p.tokens, t.symbol) })}
              sub={t.name}
            />
          ))}
        </View>
      ),
      sub: `Your brief watches them for big price moves, and ${STARTER_TOKENS.filter((t) => t.pool)
        .map((t) => t.symbol)
        .join(', ')} for pulled liquidity too.`,
      title: `Pick up to ${MAX_SIGNUP_TOKENS} tokens`,
    },
    watch: {
      can: !nothingPicked,
      content: (
        <View style={{ gap: 10 }}>
          <Toggle
            label="Tokens and assets"
            on={p.watch.market}
            onPress={() => setP({ ...p, watch: { ...p.watch, market: !p.watch.market } })}
            sub="Big price moves, and pulled liquidity where we track a pool"
          />
          <Toggle
            label="Work and opportunities"
            on={p.watch.work}
            onPress={() => setP({ ...p, watch: { ...p.watch, work: !p.watch.work } })}
            sub="Bounties, projects and hackathons that fit you"
          />
          <Toggle
            label="Developer updates"
            on={p.watch.dev}
            onPress={() => setP({ ...p, watch: { ...p.watch, dev: !p.watch.dev } })}
            sub="New major versions of Solana SDKs your repo uses"
          />
        </View>
      ),
      sub: "Pick any. You'll only set up what you pick.",
      title: 'What should we watch for you?',
    },
    where: {
      content: (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {REGIONS.map((r) => (
            <Toggle
              key={r}
              label={r}
              on={p.region === r}
              onPress={() => setP({ ...p, region: p.region === r ? '' : r })}
            />
          ))}
        </View>
      ),
      sub: "We use it to match a listing's region. A listing marked Global matches any region.",
      title: 'Where are you based?',
    },
  }

  const b = body[step]
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <ScrollView contentContainerStyle={{ gap: 24, padding: 24, paddingTop: 64 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: c.ink3, fontSize: 13 }}>{`Step ${i + 1} of ${steps.length}`}</Text>
        <Heading sub={b.sub} title={b.title} />
        {b.content}
      </ScrollView>
      <View style={{ gap: 10, padding: 24, paddingBottom: 32 }}>
        <MainButton
          disabled={b.can === false}
          label={i === steps.length - 1 ? 'See my brief' : 'Continue'}
          onPress={i === steps.length - 1 ? finish : next}
        />
        {i > 0 ? <MainButton kind="quiet" label="Back" onPress={back} /> : null}
      </View>
    </View>
  )
}
