import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { BackHandler, Image, ScrollView, TextInput, View } from 'react-native'

import { BriefConnect } from '@/features/brief/brief-connect'
import {
  EMPTY_PROFILE,
  MAX_SIGNUP_TOKENS,
  REGIONS,
  SDK_CHIPS,
  SKILL_CHIPS,
  STARTER_TOKENS,
  type Profile,
} from '@/features/brief/data/profile'
import { $editing, saveProfile, useEditing, useHideTabBar, useProfile } from '@/features/brief/data/profile-store'
import { ART } from '@/features/brief/ui/art'
import { useUpdateCardSpace } from '@/features/shell/data-access/use-update-card-space'
import {
  Backdrop,
  BackButton,
  Body,
  Box,
  FONT,
  Heading,
  INK,
  MainButton,
  SOLANA_PURPLE,
  T,
  Toggle,
  useInsets,
  usePalette,
} from '@/features/brief/ui/brief-ui'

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

const HOW = [
  { art: ART.eye, sub: 'Your tokens, work and code.', tag: 'We watch', turn: -5 },
  { art: ART.bell, sub: 'Only the one that matters.', tag: 'We pick one', turn: 4 },
  { art: ART.bubble, sub: 'And what waited.', tag: 'We say why', turn: -4 },
]

// The tilt of the tags in the design, repeated along a list.
const TILT = [-3, 2, -2, 3, -1, 2]
const tilt = (i: number) => TILT[i % TILT.length]!

// Back to Settings, where changing the answers starts.
function cancel() {
  $editing.set(false)
  router.navigate('/settings')
}

const toggle = <X,>(list: X[], x: X) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

export function BriefFeatureSetup() {
  const c = usePalette()
  const insets = useInsets()
  // Room for the update card, which floats over setup too (adversary updates r13).
  const { space } = useUpdateCardSpace()
  useHideTabBar()
  const saved = useProfile()
  const editing = useEditing()
  // Start setup again keeps the earlier answers, so editing one thing is quick.
  const [p, setP] = useState<Profile>({ ...EMPTY_PROFILE, ...saved, done: false })
  const [step, setStep] = useState<Step>('intro')
  const steps = stepsFor(p)
  const i = Math.max(0, steps.indexOf(step))
  const next = () => setStep(steps[Math.min(i + 1, steps.length - 1)]!)
  const back = () => setStep(steps[Math.max(i - 1, 0)]!)
  const finish = () => {
    saveProfile({ ...p, done: true })
    $editing.set(false)
  }
  // Android's back button goes one step back too; on the first screen it cancels a change of the answers, and
  // otherwise keeps its usual meaning.
  const before = i > 0 ? steps[i - 1]! : null
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (before) setStep(before)
        else if ($editing.get()) cancel()
        else return false
        return true
      })
      return () => sub.remove()
    }, [before]),
  )

  const nothingPicked = !p.watch.market && !p.watch.work && !p.watch.dev
  const body: Record<
    Exclude<Step, 'intro'>,
    { title: string; sub?: string; content?: React.ReactNode; can?: boolean }
  > = {
    how: {
      content: (
        <View style={{ gap: 26, paddingTop: 8 }}>
          {HOW.map((h, n) => (
            <View
              key={h.tag}
              style={{ alignItems: 'center', flexDirection: n % 2 ? 'row-reverse' : 'row', gap: 16, minHeight: 104 }}
            >
              <Image
                accessible={false}
                source={h.art}
                style={{ height: 104, transform: [{ rotate: n % 2 ? '8deg' : '-8deg' }], width: 104 }}
              />
              <View style={{ alignItems: n % 2 ? 'flex-end' : 'flex-start', flexShrink: 1, gap: 10 }}>
                <View
                  style={{
                    backgroundColor: c.tag,
                    borderRadius: 999,
                    elevation: 4,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    transform: [{ rotate: `${h.turn}deg` }],
                  }}
                >
                  <T color={c.tagInk} f="tag" size={17} style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>
                    {h.tag}
                  </T>
                </View>
                <T lh={21} size={15} style={{ maxWidth: 200, textAlign: n % 2 ? 'right' : 'left' }}>
                  {h.sub}
                </T>
              </View>
            </View>
          ))}
        </View>
      ),
      title: "Here's how it works",
    },
    name: {
      content: (
        <View style={{ gap: 10 }}>
          <T f="semi" size={14}>
            Your name
          </T>
          <TextInput
            accessibilityLabel="Your name"
            autoCapitalize="words"
            maxLength={40}
            onChangeText={(name) => setP({ ...p, name })}
            placeholder="First name or nickname"
            placeholderTextColor={c.ink3}
            style={{
              backgroundColor: c.bg,
              borderColor: c.outline,
              borderRadius: 14,
              borderWidth: 1,
              color: c.ink,
              fontFamily: FONT.body,
              fontSize: 16,
              minHeight: 56,
              paddingHorizontal: 18,
            }}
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
        <View style={{ gap: 18 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {SDK_CHIPS.map((s, n) => {
              const on = p.packages[s.pkg] !== undefined
              return (
                <Toggle
                  key={s.pkg}
                  label={s.label}
                  look="tag"
                  on={on}
                  onPress={() => {
                    const packages = { ...p.packages }
                    if (on) delete packages[s.pkg]
                    else packages[s.pkg] = s.major
                    setP({ ...p, packages })
                  }}
                  turn={tilt(n)}
                />
              )
            })}
          </View>
          {SDK_CHIPS.filter((s) => p.packages[s.pkg] !== undefined).map((s) => (
            <Box key={s.pkg}>
              <View style={{ gap: 2 }}>
                <T f="bold" size={15}>{`Which ${s.label} is your repo on?`}</T>
                <T color={c.ink3} size={13}>{`${s.pkg} ${p.packages[s.pkg]}.x`}</T>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[0, 1, 2, 3].map((m) => (
                  <Toggle
                    key={m}
                    label={`${m}.x`}
                    on={p.packages[s.pkg] === m}
                    onPress={() => setP({ ...p, packages: { ...p.packages, [s.pkg]: m } })}
                  />
                ))}
              </View>
            </Box>
          ))}
        </View>
      ),
      sub: 'Your brief tells you when one gets a new major version.',
      title: 'Which SDKs do you use?',
    },
    skills: {
      can: p.skills.length > 0,
      content: (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {SKILL_CHIPS.map((s, n) => (
            <Toggle
              key={s.label}
              label={s.label}
              look="tag"
              turn={tilt(n)}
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
        <View style={{ gap: 14 }}>
          <T
            color={c.ink2}
            f="semi"
            size={14}
          >{`${p.tokens.length} of ${MAX_SIGNUP_TOKENS}${p.tokens.length >= MAX_SIGNUP_TOKENS ? '. Untick one to pick another.' : ''}`}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 }}>
            {STARTER_TOKENS.map((t) => (
              <View key={t.symbol} style={{ width: '31.5%' }}>
                <Toggle
                  disabled={p.tokens.length >= MAX_SIGNUP_TOKENS && !p.tokens.includes(t.symbol)}
                  label={t.symbol}
                  look="tile"
                  on={p.tokens.includes(t.symbol)}
                  onPress={() => setP({ ...p, tokens: toggle(p.tokens, t.symbol) })}
                  sub={t.name}
                  token={t.symbol}
                />
              </View>
            ))}
          </View>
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
            art={ART.coin}
            label="Tokens and assets"
            look="card"
            on={p.watch.market}
            onPress={() => setP({ ...p, watch: { ...p.watch, market: !p.watch.market } })}
            sub="Big price moves, and pulled liquidity where we track a pool"
          />
          <Toggle
            art={ART.case}
            label="Work and opportunities"
            look="card"
            on={p.watch.work}
            onPress={() => setP({ ...p, watch: { ...p.watch, work: !p.watch.work } })}
            sub="Bounties, projects and hackathons that fit you"
          />
          <Toggle
            art={ART.laptop}
            label="Developer updates"
            look="card"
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

  if (step === 'intro') return <BriefConnect onCancel={editing ? cancel : undefined} onNext={next} />

  const b = body[step]
  const last = i === steps.length - 1
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop flat />
      <View
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          gap: 8,
          paddingHorizontal: 12,
          paddingTop: Math.max(insets.top, 24) + 8,
        }}
      >
        <BackButton color={c.ink} onPress={back} />
        <Progress at={i} of={steps.length - 1} />
        <View style={{ width: 48 }} />
      </View>
      <ScrollView
        contentContainerStyle={{ gap: 22, padding: 24, paddingBottom: Math.max(24, space), paddingTop: 20 }}
        key={step}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Heading sub={b.sub} title={b.title} />
        {b.content}
      </ScrollView>
      <View style={{ paddingBottom: Math.max(insets.bottom, 12) + 16, paddingHorizontal: 24, paddingTop: 10 }}>
        <MainButton
          disabled={b.can === false}
          label={last ? 'See my brief' : 'Continue'}
          onPress={last ? finish : next}
        />
      </View>
    </View>
  )
}

// Where the person is: filled segments, a dot on the current one, and the count.
function Progress({ at, of }: { at: number; of: number }) {
  const c = usePalette()
  return (
    <View
      accessibilityLabel={`Step ${at} of ${of}`}
      accessible
      style={{ alignItems: 'center', flex: 1, flexDirection: 'row', gap: 12, justifyContent: 'center' }}
    >
      <View style={{ flexDirection: 'row', flexShrink: 1, gap: 5, maxWidth: 190, width: '70%' }}>
        {Array.from({ length: of }, (_, n) => (
          <View
            key={n}
            style={{
              backgroundColor: n < at ? SOLANA_PURPLE : c.track,
              borderRadius: 4,
              flex: 1,
              height: 8,
              justifyContent: 'center',
            }}
          >
            {n === at - 1 ? (
              <View
                style={{
                  backgroundColor: '#FFFFFF',
                  borderColor: INK,
                  borderRadius: 7,
                  borderWidth: 2.5,
                  height: 14,
                  position: 'absolute',
                  right: -5,
                  width: 14,
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
      <T color={c.ink2} f="semi" size={14}>{`${at}/${of}`}</T>
    </View>
  )
}
