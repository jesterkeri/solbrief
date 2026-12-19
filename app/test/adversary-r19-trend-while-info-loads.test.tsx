/// <reference types="jest" />
// Adversary round 19 (token checker). Spec: "Missing or contradictory data is 'not reported'" and "never a ...
// impossible or wrongly labelled number". Round 16 made the screen refuse a holder trend whose last count is more than
// 1.5 times off the holder count in the token's safety details ("CoinGecko's holder history does not match its holder
// count"). Round 17 made the verdict and the rows wait for the answer that can overturn them. The Holders section does
// not wait: while the safety details are still loading the count is unknown, the check is skipped, and the screen
// writes "52,865 holders, up 0.1% in 1 day" as the trend. When the details arrive (824,109 holders, 15 times more) it
// takes the sentence back. For that time a person reads a holder count the screen itself holds to be contradicted.
// Real saved JUP answers (jup-token.json, jup-info.json) and CoinGecko's documented holder history
// (docs-pippin-holderchart.json, moved to end today, re-addressed to JUP).
// Run: cd app && npx jest test/adversary-r19-trend-while-info-loads.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

import { freshHolderChart } from './fixtures/fresh-chart'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
let releaseInfo: () => void = () => undefined
const gate = new Promise<void>((r) => {
  releaseInfo = r
})
const body = (b: unknown) => ({ json: async () => b, ok: true, status: 200 })
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  if (path === 'tokeninfo') {
    await gate
    return body(require('../src/features/token/data/fixtures/jup-info.json'))
  }
  if (path === 'holderchart')
    return body(freshHolderChart(require('../src/features/token/data/fixtures/docs-pippin-holderchart.json'), JUP))
  if (path === 'token') return body(require('../src/features/token/data/fixtures/jup-token.json'))
  if (path === 'search') return body({ data: [], included: [] })
  if (path === 'holders') return { json: async () => ({ error: 'not on plan' }), ok: false, status: 403 }
  return { json: async () => ({ error: 'not found' }), ok: false, status: 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a holder trend that the safety details will contradict is not written while they are still loading', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/Top holders: Not available/)).toBeTruthy()
  await new Promise((r) => setTimeout(r, 300))
  // The details have not answered: the count they hold is not known yet.
  expect(screen.queryByText('Still checking')).toBeTruthy()
  const said = (re: RegExp) => screen.queryAllByText(re).map((n) => String(n.props.children))
  expect(said(/^[\d,]+ holders, /)).toEqual([])
  releaseInfo()
  expect(await screen.findByText(/holder history does not match its holder count/)).toBeTruthy()
})
