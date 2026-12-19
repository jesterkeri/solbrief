/// <reference types="jest" />
// Adversary round 9 (token checker). Real saved JUP answers (jup-token.json, jup-info.json), changed only where each
// test says so. The screen must not write a number that cannot be true, or that is rounded to a different one.
// Run: cd app && npx jest test/adversary-r9-display-numbers.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const fresh = () => JSON.parse(JSON.stringify(require('../src/features/token/data/fixtures/jup-token.json')))

let token: any
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  const a =
    path === 'token'
      ? { body: token, status: 200 }
      : path === 'tokeninfo'
        ? { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 }
        : path === 'search'
          ? { body: { data: [], included: [] }, status: 200 }
          : { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')
const open = async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Biggest pools')).toBeTruthy()
}

test('a price of a nonillion dollars is not written out as a price', async () => {
  // Same reasoning as r8: no one token is worth a quadrillion dollars, so such a figure is a broken answer.
  token = fresh()
  token.data.attributes.price_usd = '1000000000000000000000000000000'
  await open()
  expect(screen.queryByText(/\$[\d,]{20,}/)).toBeNull()
})

test('a 24 h move of +99.96% is not shown as +99.9%', async () => {
  token = fresh()
  for (const p of token.included) if (p.type === 'pool') p.attributes.price_change_percentage.h24 = '99.96'
  await open()
  expect(screen.queryByText(/\+99\.9% in 24 h/)).toBeNull()
})

test('a 24 h move of 1e22 percent is not written in exponent form', async () => {
  token = fresh()
  for (const p of token.included)
    if (p.type === 'pool') p.attributes.price_change_percentage.h24 = '10000000000000000000000'
  await open()
  expect(screen.queryByText(/\d[eE][+-]?\d/)).toBeNull()
})
