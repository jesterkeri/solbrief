/// <reference types="jest" />
// Adversary sc1 against feat/app-screens 786ff29. Harness as in brief-screens.test.tsx.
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
jest.mock('@/features/brief/push/push-notifications', () => ({
  registerForPushNotifications: jest.fn(async () => ({ status: 'granted', token: 'x' })),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
global.fetch = jest.fn(async () => ({ json: async () => ({}), ok: false, status: 500 })) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { BriefFeatureSetup } = require('@/features/brief/brief-feature-setup')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { briefQuery, REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $replay.set(null)
})
afterEach(() => qc.clear())

test('setup cannot finish with Developer updates ticked and no SDK picked (the brief could never match it)', async () => {
  await render(wrap(<BriefFeatureSetup />))
  for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Continue')) // intro, how, name -> watch
  await fireEvent.press(screen.getByText('Developer updates'))
  // watch -> repo, then try to go on without ticking any SDK, up to the last step
  for (let i = 0; i < 4; i++) {
    const next = screen.queryByText('Continue') ?? screen.queryByText('Not now')
    if (!next) break
    await fireEvent.press(next)
  }
  const p = $profile.get()
  const finished = p.done
  // Either setup refused to finish, or what it saved asks the backend about a package.
  expect(!finished || briefQuery(p).includes('pkg=')).toBe(true)
})

test('a failed load says it failed and does not also say "Quiet today."', async () => {
  $replay.set(REPLAY_PERSONAS[3])
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('We could not load your brief')).toBeTruthy()
  expect(screen.queryByText('Quiet today.')).toBeNull()
})

// Codex screens r1 F3: this build is feed-only, so setup neither asks for nor promises notifications.
test('setup never asks for notifications or promises them', async () => {
  let promised = 0
  const look = () => (promised += screen.queryAllByText(/notif|alert/i).length)
  await render(wrap(<BriefFeatureSetup />))
  for (let i = 0; i < 3; i++) {
    look()
    await fireEvent.press(screen.getByText('Continue'))
  }
  await fireEvent.press(screen.getByText('Tokens and assets'))
  look()
  await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.press(screen.getByText('JUP'))
  look()
  await fireEvent.press(screen.getByText('See my brief'))
  expect($profile.get().done).toBe(true)
  expect(promised).toBe(0)
})
