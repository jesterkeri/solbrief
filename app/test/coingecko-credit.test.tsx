/// <reference types="jest" />
// CoinGecko's attribution guide (brand.coingecko.com/resources/attribution-guide): one of its wordings,
// linked to CoinGecko, next to the data. Live CoinGecko data gets "Powered by CoinGecko API" as a link on
// the feed, on the event page and in Settings; Demo replay samples are not credited to CoinGecko.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'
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
jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => (k === 'profile:v1' ? mockProfile : undefined),
    set: () => undefined,
  }),
}))
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenURL(url) }))
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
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
// The backend's real replay output (test/fixtures), served as live (sample: false) unless the app asks for
// replay=1. Both of its items are CoinGecko events.
const market = require('./fixtures/brief-replay-market.json')
global.fetch = jest.fn(async (url: string) => ({
  json: async () => ({ ...market, sample: url.includes('replay=1') }),
  ok: true,
  status: 200,
})) as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { SettingsFeatureEntry } = require('@/features/settings/settings-feature-entry')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

const CREDIT = 'Powered by CoinGecko API'
const URL = 'https://www.coingecko.com/en/api/'

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockOpenURL.mockClear()
})
afterEach(() => qc.clear())

async function pressCredit() {
  const credit = screen.getAllByText(CREDIT)[0]
  expect(credit.props.accessibilityRole).toBe('link')
  await fireEvent.press(credit)
  expect(mockOpenURL).toHaveBeenCalledWith(URL)
}

test('each live CoinGecko card in the feed carries the linked credit, and no sample label', async () => {
  $replay.set(null)
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  expect(screen.queryByText('Sample events.')).toBeNull()
  // Both items of this brief are CoinGecko events: one credit on each card, next to its data.
  expect(screen.getAllByText(CREDIT)).toHaveLength(market.items.length)
  await pressCredit()
})

test('a live CoinGecko event page carries the linked credit next to its data', async () => {
  $replay.set(null)
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  await pressCredit()
})

test('Demo replay samples are labelled as samples and not credited to CoinGecko', async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  expect(screen.getByText('Sample event for Demo replay, not live data.')).toBeTruthy()
  expect(screen.queryByText(CREDIT)).toBeNull()
  qc.clear()
  await render(wrap(<BriefFeatureFeed />))
  expect(await screen.findByText('Sample events.')).toBeTruthy()
  expect(screen.queryByText(CREDIT)).toBeNull()
})

test('Settings carries the linked credit', async () => {
  await render(<SettingsFeatureEntry />)
  await pressCredit()
  expect(screen.getByText('Opportunities from Superteam Earn, SDK releases from npm')).toBeTruthy()
})
