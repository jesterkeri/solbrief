/// <reference types="jest" />
// Adversary round 17 (token checker). Spec: "a real token is never flagged" as a copy; a token is real when CoinGecko
// gives it a coin id, in any of its answers (adversary r12: the search or the safety details may give an id the token
// answer lacks, and then the two disagree, so whether it is listed is not known and the check is "not reported").
// The safety details are a separate request. While they are still loading, the look-alike row already says
// "May be a copy of another token" (red, "!") for a token the safety details are about to call a listed coin. The
// verdict waits, but the row is on the screen, and when the details fail or are slow (up to the 15 s timeout) the
// person reads a copy warning about a token CoinGecko lists.
// Real saved answers (pengu-search.json, jup-token.json, jup-info.json, 2026-12-18); the token answer is the saved
// PENGU search's own unlisted "Pudgy Penguins" token (DUKWSo...), its coin id removed in the token answer only, and
// the safety details name it a CoinGecko coin.
// Run: cd app && npx jest test/adversary-r17-copy-while-info-loads.test.tsx --testTimeout=60000 --maxWorkers=3
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const COPY = 'DUKWSouWpba51dfwdQMv4yc8jwPHv7SsRTKPcvaCFMS4'
const FIX = {
  info: require('../src/features/token/data/fixtures/jup-info.json'),
  search: require('../src/features/token/data/fixtures/pengu-search.json'),
  token: require('../src/features/token/data/fixtures/jup-token.json'),
}

const token = JSON.parse(JSON.stringify(FIX.token))
Object.assign(token.data.attributes, {
  address: COPY,
  coingecko_coin_id: null,
  name: 'Pudgy Penguins',
  symbol: 'PENGU',
})
token.included
  .filter((p: any) => p.type === 'pool')
  .forEach((p: any, i: number) => {
    p.attributes.reserve_in_usd = i === 0 ? '1000' : '10'
    p.relationships.base_token.data.id = `solana_${COPY}`
  })
token.data.attributes.total_reserve_in_usd = '1020'
const info = JSON.parse(JSON.stringify(FIX.info))
Object.assign(info.data.attributes, { address: COPY, coingecko_coin_id: 'pudgy-penguins', is_honeypot: 'no' })

let releaseInfo: () => void = () => undefined
const infoGate = new Promise<void>((r) => {
  releaseInfo = r
})
const answer = (body: unknown) => ({ json: async () => body, ok: true, status: 200 })
global.fetch = jest.fn(async (url: string) => {
  const path = new URL(url).pathname.replace('/coingecko/', '')
  if (path === 'search') return answer(FIX.search)
  if (path === 'token') return answer(token)
  if (path === 'tokeninfo') {
    await infoGate
    return answer(info)
  }
  return { json: async () => ({ error: 'not found' }), ok: false, status: 404 }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('no copy warning is shown for a token while the safety details that may list it are still loading', async () => {
  await render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })}>
      <TokenFeatureCheck start={COPY} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^PENGU · Pudgy Penguins$/)).toBeTruthy()
  // The market answer and both look-alike searches are in; the safety details are not.
  expect(await screen.findByText('Still checking')).toBeTruthy()
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByText('Still checking')).toBeTruthy()
  expect(screen.queryByText('May be a copy of another token')).toBeNull()
  releaseInfo()
  // Once the details arrive and name the token a coin, the answers disagree: not a copy, not a pass.
  expect(await screen.findByText('Name copies')).toBeTruthy()
  expect(screen.queryByText('May be a copy of another token')).toBeNull()
})
