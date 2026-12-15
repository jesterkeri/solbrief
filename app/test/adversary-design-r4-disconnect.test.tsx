/// <reference types="jest" />
// Adversary design r4. Spec 3: "A double tap never sends two wallet requests". Spec 2: no one can get stuck, also
// "a wallet that never answers". Connect and Sign go through oneWalletRequest (wallet-request.ts), which refuses a
// second request while one is open and gives up on a silent wallet after GIVE_UP_MS. Disconnect on the Wallet tab
// (wallet-feature-account.tsx) is also a request to the wallet app (Mobile Wallet Adapter deauthorize) but has only
// a React state guard, so
//   1. two taps that land before the screen redraws call disconnect() twice (the same shape as codex-design-r1 F1), and
//   2. a wallet that never answers leaves the button on "Disconnecting", disabled, until the app restarts.
// Same harness as codex-design-r1.test.tsx: both taps are delivered in one act, before the first one's busy state is drawn.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react-native'

import { GIVE_UP_MS } from '@/features/wallet/data-access/wallet-request'

jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: { hide: jest.fn(), show: jest.fn() } }) }))
jest.mock('@/features/wallet/data-access/use-get-primary-skr-domain', () => ({ useGetPrimarySkrDomain: () => ({}) }))
jest.mock('@/features/wallet/data-access/use-has-seeker-genesis-token', () => ({
  useHasSeekerGenesisToken: () => ({}),
}))
jest.mock('@/features/wallet/wallet-feature-balance', () => ({ WalletFeatureBalance: () => null }))
const { WalletFeatureAccount } = require('@/features/wallet/wallet-feature-account')

const ACCOUNT = { address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' }
const silentWallet = () => jest.fn(() => new Promise<void>(() => {}))
let qc: QueryClient
const wrap = (disconnect: () => Promise<void>) => (
  <QueryClientProvider client={qc}>
    <WalletFeatureAccount account={ACCOUNT} disconnect={disconnect} />
  </QueryClientProvider>
)
beforeEach(() => {
  jest.useFakeTimers()
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } })
})
// The open request outlives the screen, so let it be given up before the next test.
afterEach(() => {
  jest.advanceTimersByTime(GIVE_UP_MS + 1000)
  jest.useRealTimers()
  qc.clear()
})

test('two taps on Disconnect ask the wallet once', async () => {
  const disconnect = silentWallet()
  await render(wrap(disconnect))
  const button = screen.getByRole('button', { name: 'Disconnect wallet' })
  await act(async () => {
    button.props.onClick({ stopPropagation() {} })
    button.props.onClick({ stopPropagation() {} })
  })
  expect(disconnect).toHaveBeenCalledTimes(1)
})

test('a wallet that never answers a Disconnect does not keep the button off for ever', async () => {
  const disconnect = silentWallet()
  await render(wrap(disconnect))
  await act(async () => {
    screen.getByRole('button', { name: 'Disconnect wallet' }).props.onClick({ stopPropagation() {} })
  })
  expect(screen.getByRole('button', { name: 'Disconnect wallet' })).toBeDisabled()
  await act(async () => {
    jest.advanceTimersByTime(GIVE_UP_MS + 1000)
  })
  expect(screen.getByRole('button', { name: 'Disconnect wallet' })).toBeEnabled()
})
