/// <reference types="jest" />
// Adversary round 18. Coverage gaps found by mutation: (1) replacing the card's `cluster.id === 'solana:devnet'`
// gate with `true` left every test green; (2) removing `key={eventId}` from the event route (state of one
// event's card leaking onto the next) left every test green. Same mocks as adversary-r11-devnet-card.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockClusterId = { current: 'solana:devnet' }
const mockParams = { id: 'first' }
// Settings and the event page read the on-phone profile (MMKV, a native module jest cannot load).
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams }))
// The event page loads the event from the brief. Here it is a found market event (a price move) with the
// route's id, so the page shows the Team response card these tests exercise. (Before Codex screens r1 F1
// the card also showed on a not-found page, and this mock returned not found.)
jest.mock('@/features/brief/data/use-brief-event', () => ({
  useBriefEvent: (id: string) => ({
    brief: { items: [], now: '2026-12-11T14:05:00.000Z', push: null, sample: false },
    item: {
      event: {
        evidence: { pctMove: 9, source: 'coingecko' },
        id,
        observedAt: '2026-12-11T14:02:00.000Z',
        subject: { token: 'JUP' },
        type: 'price_move',
      },
      push: false,
      reasons: ['r'],
    },
    loading: false,
  }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
const mockGenesis = jest.fn()
const mockSign = jest.fn()
jest.mock('@wallet-ui/react-native-kit', () => ({
  getExplorerUrl: () => 'x',
  useMobileWallet: () => ({ account: { address: 'A' }, connect: jest.fn(), getTransactionSigner: jest.fn() }),
}))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({
    client: { rpc: { getGenesisHash: () => ({ send: () => mockGenesis() }) } },
    cluster: { id: mockClusterId.current, url: 'https://example.invalid' },
  }),
}))
jest.mock('@/features/wallet/util/execute-wallet-sign-and-send-transaction', () => ({
  executeWalletSignAndSendTransaction: (...a: unknown[]) => mockSign(...a),
}))
jest.mock('@/features/shell/ui/shell-ui-page', () => ({
  ShellUiPage: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/tools/ui/tools-ui-status-alert', () => ({
  ToolsUiStatusAlert: ({ title, description }: { title: string; description: string }) => {
    const { Text } = jest.requireActual('react-native')
    return <Text>{`${title}|${description}`}</Text>
  },
}))
jest.mock('@/features/wallet/ui/wallet-ui-connect-button', () => ({ WalletUiConnectButton: () => null }))
jest.mock('heroui-native/card', () => {
  const { Text, View } = jest.requireActual('react-native')
  const Card = ({ children }: { children: React.ReactNode }) => <View>{children}</View>
  Card.Title = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  Card.Description = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  return { Card }
})
jest.mock('heroui-native/button', () => {
  const { Text, Pressable } = jest.requireActual('react-native')
  return {
    Button: ({ children, onPress }: { children: React.ReactNode; onPress: () => void }) => (
      <Pressable onPress={onPress}>
        <Text>{children}</Text>
      </Pressable>
    ),
  }
})

import EventScreen from '@/app/event/[id]'
import { DEVNET_GENESIS_HASH } from '@/features/brief/devnet'

beforeEach(() => {
  mockGenesis.mockReset()
  mockSign.mockReset()
  mockClusterId.current = 'solana:devnet'
  mockParams.id = 'first'
})

test('on a non-devnet cluster the card offers no signing at all', async () => {
  mockClusterId.current = 'solana:mainnet'
  await render(<EventScreen />)
  expect(screen.getByText(/Not on devnet/)).toBeTruthy()
  expect(screen.queryByText('Investigating')).toBeNull()
})

test('the signed-update state of one event never shows on the next event', async () => {
  mockGenesis.mockResolvedValue(DEVNET_GENESIS_HASH)
  mockSign.mockResolvedValue('sigsigsigsigsigsig')
  const view = await render(<EventScreen />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText(/Update signed/)).toBeTruthy())
  mockParams.id = 'second'
  await view.rerender(<EventScreen />)
  expect(screen.queryByText(/Update signed/)).toBeNull()
})

test('after a signed response the card does not say there is no response', async () => {
  mockGenesis.mockResolvedValue(DEVNET_GENESIS_HASH)
  mockSign.mockResolvedValue('sigsigsigsigsigsig')
  await render(<EventScreen />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText(/Update signed/)).toBeTruthy())
  expect(screen.queryByText(/No response from/)).toBeNull()
})
