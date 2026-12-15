/// <reference types="jest" />
// Adversary: the event page of a Superteam event prints the brief's runner-up line, which can name a live
// CoinGecko event ("BONK's 18% rise ..."). CoinGecko data shown there needs the linked credit too.
// Fixture: backend buildBrief() (backend/src/brief.ts) over REPLAY_EVENTS for the profile
// skill=Video&region=Nigeria&hold=BONK:500, run on 2026-12-14 with sample=false (a live-shaped brief).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactNode } from 'react'

const mockOpenURL = jest.fn(async (_url: string) => true)
const mockProfile = JSON.stringify({
  done: true,
  name: 'Ada',
  packages: {},
  region: '',
  skills: [],
  tokens: ['JUP'],
  watch: { dev: false, market: true, work: false },
})
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => (k === 'profile:v1' ? mockProfile : undefined),
    set: () => undefined,
  }),
}))
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenURL(url) }))
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: 'sample_jup_withdrawal' }),
}))
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { name: 'Sol Brief', version: '1.0.0' } },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false, tintColor: '#00f' }) }))
jest.mock('@/features/shell/ui/shell-ui-page', () => ({
  ShellUiPage: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/shell/ui/shell-ui-theme-switcher', () => ({ ShellUiThemeSwitcher: () => null }))
jest.mock('heroui-native/card', () => {
  const { Text, View } = jest.requireActual('react-native')
  const Card = ({ children }: { children: React.ReactNode }) => <View>{children}</View>
  Card.Title = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  Card.Description = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  return { Card }
})
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/brief/brief-team-response', () => ({ BriefTeamResponse: () => null }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid/'
let live = require('./fixtures/brief-live-work-bonk.json')
// The live backend's GET /brief?replay=1&skill=Video&region=Nigeria&pkg=@solana/kit:2&hold=BONK:500 on
// 2026-12-14, with sample set to false: the runner-up is the SDK release, and a CoinGecko event ranks after it.
const kitBonk = require('./fixtures/brief-live-work-kit-bonk.json')
global.fetch = jest.fn(async () => ({ json: async () => live, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { $replay } = require('@/features/brief/data/profile-store')

let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockOpenURL.mockClear()
})
afterEach(() => qc.clear())

test('a live Superteam event page that prints a CoinGecko runner-up line carries the linked credit', async () => {
  $replay.set(null)
  await render(
    <QueryClientProvider client={qc}>
      <BriefFeatureEvent eventId="sample_bounty_video" />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/BONK's 18% rise/)).toBeTruthy()
  const credit = within(screen.getByTestId('what-waited')).getByText('Powered by CoinGecko API')
  expect(credit.props.accessibilityRole).toBe('link')
  await fireEvent.press(credit)
  expect(mockOpenURL).toHaveBeenCalledWith('https://www.coingecko.com/en/api/')
  // Codex cgattr r1: the bounty keeps its own source; CoinGecko is credited only beside the BONK line.
  expect(screen.getByText('Source: Superteam Earn.')).toBeTruthy()
  expect(screen.getAllByText('Powered by CoinGecko API')).toHaveLength(1)
})

test('an SDK release page keeps its npm source and credits CoinGecko beside a CoinGecko runner-up', async () => {
  // The live backend's GET /brief?replay=1&pkg=@solana/kit:2&hold=BONK:500 on 2026-12-14, sample set to
  // false: the @solana/kit major is the pick and BONK's rise is the runner-up.
  live = require('./fixtures/brief-live-kit-bonk.json')
  $replay.set(null)
  await render(
    <QueryClientProvider client={qc}>
      <BriefFeatureEvent eventId="sample_sdk_kit3" />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/BONK's 18% rise/)).toBeTruthy()
  expect(screen.getByText('Source: npm.')).toBeTruthy()
  expect(within(screen.getByTestId('what-waited')).getByText('Powered by CoinGecko API')).toBeTruthy()
  expect(screen.getAllByText('Powered by CoinGecko API')).toHaveLength(1)
})

test('a runner-up line about a non-CoinGecko event gets no CoinGecko credit, even with CoinGecko further down', async () => {
  live = kitBonk
  $replay.set(null)
  await render(
    <QueryClientProvider client={qc}>
      <BriefFeatureEvent eventId="sample_bounty_video" />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/The @solana\/kit release also qualified/)).toBeTruthy()
  expect(screen.getByText('Source: Superteam Earn.')).toBeTruthy()
  expect(screen.queryByText('Powered by CoinGecko API')).toBeNull()
})

test("a CoinGecko winner's figure is not repeated, uncredited, in a non-CoinGecko runner-up line (Codex cgattr r2)", async () => {
  // The live backend's GET /brief?replay=1&token=JUP&skill=Video&region=Nigeria on 2026-12-15, with sample set
  // to false: the JUP withdrawal is the pick and the Superteam bounty is the runner-up.
  live = require('./fixtures/brief-live-jup-work.json')
  expect(live.runnerUp).toMatch(/\$1,200,000/)
  $replay.set(null)
  await render(
    <QueryClientProvider client={qc}>
      <BriefFeatureEvent eventId={live.push} />
    </QueryClientProvider>,
  )
  const box = within(await screen.findByTestId('what-waited'))
  expect(
    box.getByText(/ also qualified, but today's one mattered more to you, so it stayed in your feed\.$/),
  ).toBeTruthy()
  expect(box.queryByText(/1,200,000|JUP/)).toBeNull()
  expect(box.queryByText('Powered by CoinGecko API')).toBeNull()
  // The pick's own data keeps its credit, under its details.
  expect(screen.getAllByText('Powered by CoinGecko API')).toHaveLength(1)
})
