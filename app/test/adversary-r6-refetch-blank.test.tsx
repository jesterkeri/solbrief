/// <reference types="jest" />
// Adversary round 6 (token checker). Goal: "blanks the whole report because one part failed". A person opens a token's
// report; later the market answer is read again in the background (it is stale after 60 s: a return to the screen does it;
// the test calls refetchQueries). The backend answers that one read 429 (the shared budget is spent). React Query keeps
// the report it already has, but Report checks market.error before market.data, so the whole report, safety checks and
// verdict included (their answers are good for 15 minutes), is replaced by one error notice.
// Real saved JUP answers. Run: cd app && npx jest test/adversary-r6-refetch-blank.test.tsx --testTimeout=60000
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const routes: Record<string, { status: number; body?: unknown }> = {
  search: { body: { data: [], included: [] }, status: 200 },
  token: { body: require('../src/features/token/data/fixtures/jup-token.json'), status: 200 },
  tokeninfo: { body: require('../src/features/token/data/fixtures/jup-info.json'), status: 200 },
}
global.fetch = jest.fn(async (url: string) => {
  const a = routes[new URL(url).pathname.replace('/coingecko/', '')] ?? { body: { error: 'not found' }, status: 404 }
  return { json: async () => a.body, ok: a.status >= 200 && a.status < 300, status: a.status }
}) as unknown as typeof fetch

const { TokenFeatureCheck } = require('@/features/token/token-feature-check')

test('a failed background read of the market answer does not replace the report already shown', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  await render(
    <QueryClientProvider client={client}>
      <TokenFeatureCheck start={JUP} />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(await screen.findByText('No one can mint more')).toBeTruthy()

  // The market answer is read again (what a return to the screen after 60 s does), and the backend is out of budget.
  routes.token = { body: { error: 'busy' }, status: 429 }
  await act(async () => {
    await client.refetchQueries({ queryKey: ['token-market', JUP] })
    await new Promise((r) => setTimeout(r, 100))
  })
  expect(screen.queryByText('We could not check this token')).toBeNull()
  expect(screen.queryByText('Busy right now')).toBeNull()
  expect(screen.getByText(/^JUP · Jupiter$/)).toBeTruthy()
  expect(screen.getByText('No one can mint more')).toBeTruthy()
})
