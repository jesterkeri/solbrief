/// <reference types="jest" />
// Adversary sc4 against feat/app-screens 01326cf. Harness as in brief-screens.test.tsx.
// test/fixtures/brief-replay-work.json: GET https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&skill=Video&region=Nigeria,
// fetched 2026-12-14 (backend main 47207e5), unedited.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useLocalSearchParams: () => ({}),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const work = require('./fixtures/brief-replay-work.json')
global.fetch = jest.fn(async () => ({ json: async () => work, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { BriefFeatureSetup } = require('@/features/brief/brief-feature-setup')
const { BriefFeatureReplay } = require('@/features/brief/brief-feature-replay')
const { $profile, $replay, saveProfile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE, REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $replay.set(null)
})
afterEach(() => qc.clear())

// Every string the screen draws, in order.
function texts(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string') out.push(node)
  else if (Array.isArray(node)) for (const n of node) texts(n, out)
  else if (node && typeof node === 'object') texts((node as { children?: unknown }).children, out)
  return out
}
const all = () => texts(screen.toJSON()).join(' | ')

// Spec: "Every number shown is the value the backend sent." The backend says "It closes in 20 hours."
// (deadline 12 Dec 10:00, now 11 Dec 14:05 = 19h55m, rounded); the app's own chip floors it to "19 hours left".
// The same page then shows two different numbers for one deadline.
test('the Video bounty page gives one number for the time left, not 19 hours and 20 hours', async () => {
  $replay.set(REPLAY_PERSONAS[1])
  await render(wrap(<BriefFeatureEvent eventId="sample_bounty_video" />))
  expect(await screen.findByText('Why this is your one')).toBeTruthy()
  const page = all()
  const reason = /It closes in (\d+) hours?\./.exec(page)
  const chip = /(\d+) hours? left/.exec(page)
  expect(reason).not.toBeNull()
  if (chip) expect(chip[1]).toBe(reason![1])
})

// Rules: "A listing's region is shown as 'Region: X' (or 'region X'), never as 'Open to ...' or anything
// claiming who may apply." The backend sentence "It is listed for your region." is drawn verbatim.
// Not a defect by the stated rule (Joshua's spec: a region says where a listing is posted; only claims about
// who may apply are forbidden). "It is listed for your region." states where. Skipped, disclosed to Codex.
test.skip('the Video bounty page does not say the listing is "for your region"', async () => {
  $replay.set(REPLAY_PERSONAS[1])
  await render(wrap(<BriefFeatureEvent eventId="sample_bounty_video" />))
  expect(await screen.findByText('Why this is your one')).toBeTruthy()
  expect(all()).not.toMatch(/listed for your region|open to|for people in/i)
})

// Setup step "Where are you based?" says every Global listing shows and that each one says who can apply.
// The ranker shows a listing only when a skill matches, and quotes eligibility only when the listing has some.
test('the "Where are you based?" step does not promise what the ranker does not do', async () => {
  await render(wrap(<BriefFeatureSetup />))
  for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.press(screen.getByText('Work and opportunities'))
  await fireEvent.press(screen.getByText('Continue')) // skills
  await fireEvent.press(screen.getByText('Video'))
  await fireEvent.press(screen.getByText('Continue')) // where
  expect(screen.getByText('Where are you based?')).toBeTruthy()
  expect(all()).not.toMatch(/always show|each one says who can apply/i)
})

// Rule: no text may imply a notification or alert is or was sent. "Nothing is sent to anyone else" says
// something is sent to the user.
test('the Demo replay screen does not say what is "sent"', async () => {
  await render(wrap(<BriefFeatureReplay />))
  expect(screen.getByText('Demo replay')).toBeTruthy()
  expect(all()).not.toMatch(/\bsent\b/i)
})

// A name of spaces is truthy, so the heading reads "Your brief,   ".
test('a blank name does not leave a dangling comma in the heading', async () => {
  saveProfile({
    ...EMPTY_PROFILE,
    done: true,
    name: '   ',
    watch: { dev: false, market: false, work: true },
    skills: ['Video'],
  })
  expect($profile.get().done).toBe(true)
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('One thing today.')).toBeTruthy()
  expect(all()).not.toMatch(/Your brief,\s*(\||$)/)
})
