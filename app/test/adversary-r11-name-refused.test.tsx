/// <reference types="jest" />
// Adversary round 11 (token checker). Spec: "pastes a mint address (base58 decoding to exactly 32 bytes; anything else
// is searched as a name)". A real token name with an apostrophe, an ampersand or more than 32 characters is a name, yet
// the screen refuses it with "Type at least 2 letters or numbers", and asks CoinGecko nothing. The names are real ones
// from the saved answers (src/features/token/data/fixtures/trump-search.json, pengu-search.json).
// Run: cd app && npx jest test/adversary-r11-name-refused.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const asked: string[] = []
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  return { json: async () => ({ data: [], included: [] }), ok: true, status: 200 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

const names = (() => {
  const d = require('../src/features/token/data/fixtures/trump-search.json')
  return d.included
    .map((t: any) => t.attributes.name as string)
    .filter((n: string) => /[^A-Za-z0-9 ._-]/.test(n) || n.length > 32)
})() as string[]

test('the saved answers hold real names that the search box refuses', () => {
  expect(names.length).toBeGreaterThan(0)
})

test.each(["Pepe's Dog", 'Trump Media & Technology Group', 'Official Trump Memecoin of the United States'])(
  'the name %j is searched, not refused',
  async (typed) => {
    asked.length = 0
    await render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}
      >
        <TokenFeatureCheck />
      </QueryClientProvider>,
    )
    await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), typed)
    await fireEvent.press(screen.getByText('Check'))
    await new Promise((r) => setTimeout(r, 200))
    expect(screen.queryByText('Nothing to search for')).toBeNull()
    expect(asked.some((u) => u.includes('/coingecko/search'))).toBe(true)
  },
)
