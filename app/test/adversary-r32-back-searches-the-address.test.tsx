/// <reference types="jest" />
// Token checker, adversary round 32. Spec: "a person ... pastes a mint address (base58 decoding to exactly 32 bytes;
// anything else is searched as a name)". An address is opened as a report, never searched as a name. But
// token-feature-check.tsx submit() keeps the pasted address as `submitted` too, so Back from the report (goBack ->
// setAddress(null)) falls through to <Results query={address}>: the phone asks the Worker (and CoinGecko, from the shared
// 30-a-minute budget) to search for the address as if it were a name, and lists whatever tokens that returns under
// "Pick the token". "Every answer must be about the token asked for."
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/bonk-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

const asked: string[] = []
global.fetch = jest.fn(async (url: string) => {
  asked.push(url)
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const body =
    path === 'token' ? FIX.token : path === 'tokeninfo' ? FIX.info : path === 'search' ? FIX.search : { error: 'x' }
  const ok = ['token', 'tokeninfo', 'search'].includes(path)
  return { json: async () => body, ok, status: ok ? 200 : 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck />
    </QueryClientProvider>,
  )

test('Back from the report of a pasted address does not search the address as a name', async () => {
  await show()
  await fireEvent.changeText(screen.getByLabelText('Token name, symbol or address'), JUP)
  await fireEvent.press(screen.getByText('Check'))
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  await new Promise((r) => setTimeout(r, 300))
  asked.length = 0
  await fireEvent.press(screen.getByLabelText('Back'))
  await new Promise((r) => setTimeout(r, 300))
  const searchedTheAddress = asked.filter((u) => u.includes('/coingecko/search') && u.includes(JUP))
  expect(searchedTheAddress).toEqual([])
  expect(screen.queryByText('Pick the token')).toBeNull()
})
