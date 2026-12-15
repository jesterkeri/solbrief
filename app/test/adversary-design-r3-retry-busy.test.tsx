/// <reference types="jest" />
// Adversary design r3. A brief is on screen, then a refresh (the 5-minute one, or a pull) fails (the phone lost the network). The page keeps the
// old brief and shows "We could not load your brief" with a "Try again" button. Pressing it calls brief.refetch(),
// but react-query keeps status "error" and the old error while a refetch with data runs (it only clears them when
// there is no data), so nothing changes on screen: the button is not busy, not disabled, no spinner. Spec 3: every
// button shows when it is busy or disabled (MainButton has a `busy` prop for exactly this). The same holds for
// the "Try again" under Your tokens now, which is a bare Pressable.
//
// Fixture: test/fixtures/brief-replay-quiet.json (backend GET /brief?replay=1 answer, written by the repo).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  useFocusEffect: () => {},
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const quiet = { ...require('./fixtures/brief-replay-quiet.json'), items: [], push: null, sample: false }
// First request: the brief. Second (the pull to refresh): a 503. Third (Try again): never answers.
const fetchMock = jest
  .fn()
  .mockResolvedValueOnce({ json: async () => quiet, ok: true, status: 200 })
  .mockResolvedValueOnce({ json: async () => ({}), ok: false, status: 503 })
  .mockImplementation(() => new Promise(() => {}))
global.fetch = fetchMock as unknown as typeof fetch

const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { $profile, $replay } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE } = require('@/features/brief/data/profile')

test('Try again shows that its request is out', async () => {
  $replay.set(null)
  $profile.set({ ...EMPTY_PROFILE, done: true, watch: { dev: false, market: false, work: true } })
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
  await render(
    <QueryClientProvider client={client}>
      <BriefFeatureFeed />
    </QueryClientProvider>,
  )
  expect(await screen.findByText('Nothing needed you today')).toBeTruthy()
  // The 5-minute refresh (brief-api.ts refetchInterval) or a pull, failing.
  await act(async () => {
    await client.refetchQueries({ queryKey: ['brief'] })
  })
  expect(await screen.findByText('We could not load your brief')).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
  // Let react-query tell the screen about the request that is now out.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 100))
  })
  // Either the button says it is busy or disabled, or it is gone while the request runs.
  const button = screen.queryByRole('button', { name: /Try again/ })
  const state = button?.props.accessibilityState ?? { busy: true }
  expect(state.busy === true || state.disabled === true).toBe(true)
})
