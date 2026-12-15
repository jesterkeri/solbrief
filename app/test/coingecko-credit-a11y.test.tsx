/// <reference types="jest" />
// Adversary (cgattr): the feed card is one accessible Pressable (role button). Everything inside a view
// with accessible=true is merged into that one node by TalkBack, so the "Powered by CoinGecko API" link
// inside a card cannot be focused or activated on its own: a double tap on it opens the event instead.
// Fixture: test/fixtures/brief-replay-market.json, the backend's real GET /brief?replay=1 output, served
// as live (sample false) like test/coingecko-credit.test.tsx does.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'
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
const { $replay } = require('@/features/brief/data/profile-store')

const CREDIT = 'Powered by CoinGecko API'
let qc: QueryClient
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => qc.clear())

test("the CoinGecko credit in a feed card is not swallowed into the card's accessible button group", async () => {
  $replay.set(null)
  await render(
    <QueryClientProvider client={qc}>
      <BriefFeatureFeed />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('$1.2M pulled from a JUP pool')).toBeTruthy()
  const credit = screen.getAllByText(CREDIT)[0]
  expect(credit.props.accessibilityRole).toBe('link')
  const groups: string[] = []
  for (let n = credit.parent; n; n = n.parent) {
    if (n.props?.accessible === true && n.props?.accessibilityRole) groups.push(String(n.props.accessibilityRole))
  }
  expect(groups).toEqual([])
})
