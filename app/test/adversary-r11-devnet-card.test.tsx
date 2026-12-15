/// <reference types="jest" />
// Adversary round 11. Spec rule 5: the event card's memo refuses unless the RPC's genesis hash is
// devnet's. devnet.test.ts only tests assertDevnetGenesis; removing the call from the card left every
// test green. Mocked: wallet adapter, cluster, UI kit, and the signing helper (the spy).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockGenesis = jest.fn()
const mockSign = jest.fn()
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@wallet-ui/react-native-kit', () => ({
  getExplorerUrl: () => 'x',
  useMobileWallet: () => ({ account: { address: 'A' }, connect: jest.fn(), getTransactionSigner: jest.fn() }),
}))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({
    client: { rpc: { getGenesisHash: () => ({ send: () => mockGenesis() }) } },
    cluster: { id: 'solana:devnet', url: 'https://example.invalid' },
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

import { BriefTeamResponse as BriefFeatureEvent } from '@/features/brief/brief-team-response'
import { DEVNET_GENESIS_HASH } from '@/features/brief/devnet'

beforeEach(() => {
  mockGenesis.mockReset()
  mockSign.mockReset()
})

test('a card whose RPC reports a non-devnet genesis hash never asks the wallet to sign', async () => {
  mockGenesis.mockResolvedValue('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d') // mainnet-beta genesis
  await render(<BriefFeatureEvent eventId="abc" />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText(/Signing failed/)).toBeTruthy())
  expect(mockSign).not.toHaveBeenCalled()
})

test('with devnet genesis the card does reach the signer', async () => {
  mockGenesis.mockResolvedValue(DEVNET_GENESIS_HASH)
  mockSign.mockResolvedValue('sig')
  await render(<BriefFeatureEvent eventId="abc" />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(mockSign).toHaveBeenCalledTimes(1))
})
