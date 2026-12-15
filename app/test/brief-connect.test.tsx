// The first setup screen with its real parts: connect a wallet, or go on without one. Only the native wallet
// is stood in for, with a connect() this test resolves or rejects itself.
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'

const mockToast = { hide: jest.fn(), show: jest.fn() }
let mockWallet: { account?: { address: string; label?: string }; connect: jest.Mock }
jest.mock('@wallet-ui/react-native-kit', () => ({ useMobileWallet: () => mockWallet }))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => {} }) }))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({ cluster: { id: 'solana:devnet', label: 'Devnet' } }),
}))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: mockToast }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { BriefConnect } = require('@/features/brief/brief-connect')
const ADDRESS = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'

beforeEach(() => {
  jest.clearAllMocks()
  mockWallet = { connect: jest.fn(async () => undefined) }
})

test('a person without a wallet can go on', async () => {
  const onNext = jest.fn()
  const s = await render(<BriefConnect onNext={onNext} />)
  await fireEvent.press(s.getByText('Continue without a wallet'))
  expect(onNext).toHaveBeenCalledTimes(1)
  expect(mockWallet.connect).not.toHaveBeenCalled()
})

test('Connect wallet opens the wallet once, however often it is tapped, and does not skip ahead', async () => {
  let done = () => {}
  mockWallet.connect = jest.fn(() => new Promise<void>((r) => (done = r)))
  const onNext = jest.fn()
  const s = await render(<BriefConnect onNext={onNext} />)
  await fireEvent.press(s.getByText('Connect wallet'))
  await fireEvent.press(s.getByText('Opening your wallet'))
  expect(mockWallet.connect).toHaveBeenCalledTimes(1)
  await act(async () => done())
  expect(s.getByText('Connect wallet')).toBeTruthy()
  expect(onNext).not.toHaveBeenCalled()
})

test('a wallet that says no leaves a message, and both ways on still work', async () => {
  mockWallet.connect = jest.fn(async () => {
    throw new Error('java.util.concurrent.CancellationException')
  })
  const onNext = jest.fn()
  const s = await render(<BriefConnect onNext={onNext} />)
  await fireEvent.press(s.getByText('Connect wallet'))
  await waitFor(() =>
    expect(mockToast.show).toHaveBeenCalledWith(expect.objectContaining({ label: 'Wallet connection canceled' })),
  )
  await fireEvent.press(s.getByText('Connect wallet'))
  expect(mockWallet.connect).toHaveBeenCalledTimes(2)
  await fireEvent.press(s.getByText('Continue without a wallet'))
  expect(onNext).toHaveBeenCalledTimes(1)
})

test('a connected wallet is named with its address, and Continue goes on', async () => {
  mockWallet.account = { address: ADDRESS, label: 'Seed Vault' }
  const onNext = jest.fn()
  const s = await render(<BriefConnect onNext={onNext} />)
  expect(s.getByText('Seed Vault')).toBeTruthy()
  expect(s.getByText(/^7xKX.*gAsU$/)).toBeTruthy()
  expect(s.queryByText('Connect wallet')).toBeNull()
  await fireEvent.press(s.getByText('Continue'))
  expect(onNext).toHaveBeenCalledTimes(1)
})
