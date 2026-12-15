/// <reference types="jest" />
// Codex design r1: one wallet request at a time (F1, F2), changing a finished setup can be cancelled (F3), a wrong
// RPC address is never saved or opened (F4), the event page's action covers nothing (F5), TalkBack hears a
// transaction's time and slot (F6), every sample card says so (F7), and the first screen names the network the
// wallet is asked for (F9).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

// nanostores is ESM only, which Jest cannot load here: the same two functions, as small as the store needs.
jest.mock('nanostores', () => ({
  atom: (v: unknown) => ({ get: () => v, set: (next: unknown) => void (v = next) }),
  computed: (of: { get(): unknown }[], f: (...a: unknown[]) => unknown) => ({
    get: () => f(...of.map((s) => s.get())),
  }),
}))
const mockToast = { hide: jest.fn(), show: jest.fn() }
let mockAccount: { address: string } | undefined
const mockConnect = jest.fn()
const mockSend = jest.fn()
let mockLabel = 'Devnet'
jest.mock('@wallet-ui/react-native-kit', () => ({
  createSolanaDevnet: (p: object) => ({ id: 'solana:devnet', ...p }),
  createSolanaLocalnet: (p: object) => ({ id: 'solana:localnet', ...p }),
  createSolanaMainnet: (p: object) => ({ id: 'solana:mainnet', ...p }),
  createSolanaTestnet: (p: object) => ({ id: 'solana:testnet', ...p }),
  getExplorerUrl: () => 'https://explorer.example.invalid',
  useMobileWallet: () => ({ account: mockAccount, connect: mockConnect, getTransactionSigner: jest.fn() }),
}))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: mockToast }) }))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => children,
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useFocusEffect: () => {},
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@/features/shell/ui/shell-ui-theme-switcher', () => ({ ShellUiThemeSwitcher: () => null }))
jest.mock('@/features/shell/ui/shell-ui-page', () => ({
  ShellUiPage: ({ children }: { children: ReactNode }) => children,
}))
jest.mock('@/features/settings/settings-ui-alerts', () => ({ SettingsUiAlerts: () => null }))
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
jest.mock('@/features/brief/devnet', () => ({ assertDevnetGenesis: () => undefined }))
jest.mock('@/features/wallet/util/execute-wallet-sign-and-send-transaction', () => ({
  executeWalletSignAndSendTransaction: (...a: unknown[]) => mockSend(...a),
}))
jest.mock('@/features/wallet/data-access/use-get-transaction-signatures', () => ({
  useGetTransactionSignatures: () => ({
    data: [{ blockTime: 1765800000n, confirmationStatus: 'finalized', err: null, signature: 'SIG1', slot: 4242n }],
  }),
}))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({
    client: { rpc: { getGenesisHash: () => ({ send: async () => 'x' }) } },
    cluster: { id: 'solana:devnet', label: mockLabel, url: 'https://api.devnet.solana.com' },
  }),
}))

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
const market = require('./fixtures/brief-replay-market.json')
global.fetch = jest.fn(async () => ({ json: async () => market, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefConnect } = require('@/features/brief/brief-connect')
const { BriefTeamResponse } = require('@/features/brief/brief-team-response')
const { BriefFeatureFeed } = require('@/features/brief/brief-feature-feed')
const { SettingsFeatureEntry } = require('@/features/settings/settings-feature-entry')
const { WalletFeatureActivity } = require('@/features/wallet/wallet-feature-activity')
const { createClusterStore } = require('@/features/cluster/data-access/cluster-store')
const { $editing, $profile, $replay, saveProfile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE, REPLAY_PERSONAS } = require('@/features/brief/data/profile')
const ADDRESS = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const held = () => {
  let done = (_?: unknown) => {}
  return { job: new Promise((r) => (done = r)), done: (v?: unknown) => act(async () => done(v)) }
}
beforeEach(() => {
  jest.clearAllMocks()
  mockAccount = undefined
  mockLabel = 'Devnet'
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  $replay.set(null)
  $editing.set(false)
})
afterEach(() => qc.clear())

// Both taps land before the screen has drawn the first one's busy state.
const twice = (a: { props: Record<string, any> }, b = a) =>
  act(async () => {
    a.props.onClick({ stopPropagation() {} })
    b.props.onClick({ stopPropagation() {} })
  })

test('F1: two taps on Connect wallet, or leaving and coming back, ask the wallet once', async () => {
  const w = held()
  mockConnect.mockReturnValue(w.job)
  const s = await render(<BriefConnect onNext={() => {}} />)
  await twice(s.getByRole('button', { name: 'Connect wallet' }))
  expect(mockConnect).toHaveBeenCalledTimes(1)
  await act(async () => s.unmount())
  const again = await render(<BriefConnect onNext={() => {}} />)
  await fireEvent.press(again.getByText('Opening your wallet'))
  expect(mockConnect).toHaveBeenCalledTimes(1)
  // A person can still go on without it.
  expect(again.getByText('Continue without a wallet')).toBeTruthy()
  await w.done()
  await fireEvent.press(again.getByText('Connect wallet'))
  expect(mockConnect).toHaveBeenCalledTimes(2)
})

test('F1: Try again on an old error does not open a second request', async () => {
  mockConnect.mockRejectedValueOnce(new Error('no'))
  const s = await render(<BriefConnect onNext={() => {}} />)
  await fireEvent.press(s.getByText('Connect wallet'))
  const retry = mockToast.show.mock.calls[0][0].onActionPress
  const w = held()
  mockConnect.mockReturnValue(w.job)
  await fireEvent.press(s.getByText('Connect wallet'))
  await act(async () => retry({ hide: () => {} }))
  expect(mockConnect).toHaveBeenCalledTimes(2)
  await w.done()
})

test('F1: a wallet that never answers does not keep the button busy for ever', async () => {
  jest.useFakeTimers()
  try {
    mockConnect.mockReturnValue(new Promise(() => {}))
    const s = await render(<BriefConnect onNext={() => {}} />)
    await fireEvent.press(s.getByText('Connect wallet'))
    expect(s.getByText('Opening your wallet')).toBeTruthy()
    await act(async () => jest.advanceTimersByTimeAsync(151_000))
    expect(s.getByText('Connect wallet')).toBeTruthy()
  } finally {
    jest.useRealTimers()
  }
})

test('F2: two taps on a status, or on two of them, sign one note, also after another event opens', async () => {
  mockAccount = { address: ADDRESS }
  const w = held()
  mockSend.mockReturnValue(w.job)
  const s = await render(<BriefTeamResponse eventId="evt_a" key="a" />)
  const [first, second] = s.getAllByRole('button')
  await twice(first!, second!)
  expect(mockSend).toHaveBeenCalledTimes(1)
  await s.rerender(<BriefTeamResponse eventId="evt_b" key="b" />)
  expect(s.getByText(/still busy/)).toBeTruthy()
  for (const b of s.getAllByRole('button')) expect(b).toBeDisabled()
  await w.done('sig')
  for (const b of s.getAllByRole('button')) expect(b).toBeEnabled()
})

const ME = { ...EMPTY_PROFILE, done: true, tokens: ['JUP'], watch: { dev: false, market: true, work: false } }
test('F3: Start setup again keeps the saved setup until it is finished, and can be cancelled', async () => {
  saveProfile(ME)
  const settings = await render(wrap(<SettingsFeatureEntry />))
  await fireEvent.press(settings.getByText('Start setup again'))
  expect($profile.get().done).toBe(true)
  await act(async () => settings.unmount())
  await render(wrap(<BriefFeatureFeed />))
  await fireEvent.press(await screen.findByText('Cancel and keep my answers'))
  expect($profile.get()).toEqual(ME)
  expect(require('expo-router').router.navigate).toHaveBeenLastCalledWith('/settings')
  expect(await screen.findByText(/^Your brief/)).toBeTruthy()
})

test('F3: finishing the change saves it and shows the brief; a first setup has no Cancel', async () => {
  saveProfile(ME)
  $editing.set(true)
  await render(wrap(<BriefFeatureFeed />))
  for (const b of ['Continue without a wallet', 'Continue', 'Continue', 'Continue']) {
    await fireEvent.press(screen.getByText(b))
  }
  await fireEvent.press(screen.getByText('BONK'))
  await fireEvent.press(screen.getByText('See my brief'))
  expect($profile.get()).toMatchObject({ done: true, tokens: ['JUP', 'BONK'] })
  expect(await screen.findByText(/^Your brief/)).toBeTruthy()
  await act(async () => saveProfile(EMPTY_PROFILE))
  expect(screen.getByText('Continue without a wallet')).toBeTruthy()
  expect(screen.queryByText(/^Cancel/)).toBeNull()
})

describe('F4: the RPC address', () => {
  const disk = (v?: unknown) => ({ get: () => v, set: jest.fn() })
  const url = (s: any) => s.$cluster.get().url
  const DEVNET = 'https://api.devnet.solana.com'

  test.each(['htps://example.invalid', 'example.invalid', 'https://', 'https://a b', 'https://x:99999', 'wss://x'])(
    '%s is refused and nothing changes',
    (bad) => {
      const cache = disk()
      const s = createClusterStore({ cache })
      expect(() => s.updateClusterUrl('solana:devnet', bad)).toThrow(/Nothing was changed/)
      expect(url(s)).toBe(DEVNET)
      expect(cache.set).not.toHaveBeenCalled()
    },
  )

  test.each([
    'http://10.0.2.2:8899',
    'http://localhost:8899',
    'https://rpc.example.com/?api-key=x',
    'http://[::1]:8899',
  ])('%s is accepted', (good) => {
    const s = createClusterStore({ cache: disk() })
    s.updateClusterUrl('solana:devnet', ` ${good} `)
    expect(url(s)).toBe(good)
  })

  // Codex final r1 F1: the client makes the ws:// address from this one, by case.
  test.each(['HTTPS://api.devnet.solana.com', 'Http://10.0.2.2:8899'])(
    '%s works when typed and when saved',
    (typed) => {
      const want = typed.replace(/^\w+/, (x) => x.toLowerCase())
      const cache = disk()
      const s = createClusterStore({ cache })
      s.updateClusterUrl('solana:devnet', typed)
      expect(cache.set.mock.calls[0][0].clusters[0].url).toBe(want)
      const saved = createClusterStore({
        cache: disk({ clusterId: 'solana:devnet', clusters: [{ id: 'solana:devnet', url: typed }] }),
      })
      expect([url(s), url(saved)]).toEqual([want, want])
    },
  )

  test('a wrong one saved by an earlier build is replaced at start; an emptied one stays off', () => {
    const clusters = [
      { id: 'solana:devnet', url: 'htps://example.invalid' },
      { id: 'solana:testnet', url: '' },
    ]
    const s = createClusterStore({ cache: disk({ clusterId: 'solana:devnet', clusters }) })
    expect(url(s)).toBe(DEVNET)
    expect(s.$clusters.get().find((c: any) => c.id === 'solana:testnet').isEnabled).toBe(false)
  })
})

test('F6: a transaction says its time and slot to a screen reader', async () => {
  mockAccount = { address: ADDRESS }
  await render(<WalletFeatureActivity />)
  expect(screen.getByRole('link').props.accessibilityLabel).toMatch(/SIG1, Success, \d{1,2}:\d\d.*, slot 4,242$/)
})

test('F7: every card of the Demo replay says Sample', async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(wrap(<BriefFeatureFeed />))
  await screen.findByText('Also in your brief')
  expect(screen.getAllByText('Sample')).toHaveLength(market.items.length)
})

test('F9: the first screen names the network the wallet is asked for', async () => {
  mockLabel = 'Testnet'
  await render(<BriefConnect onNext={() => {}} />)
  expect(screen.getByLabelText('Network: Testnet')).toBeTruthy()
  expect(screen.queryByText('Devnet')).toBeNull()
  expect(screen.getByRole('button', { name: 'Connect wallet' }).props.accessibilityHint).toMatch(/Testnet/)
})
