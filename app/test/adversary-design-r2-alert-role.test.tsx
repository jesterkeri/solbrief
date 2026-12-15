/// <reference types="jest" />
// Adversary design r2. At 4f672ed the status messages of the app (ToolsUiStatusAlert, WalletUiStatusAlert) were
// HeroUI <Alert>, whose root carries role="alert" (heroui-native src/primitives/alert/alert.tsx:49), so TalkBack
// announces "Signing failed", "Not on devnet" and "Update signed" the moment they appear. The redesign swapped both
// for Notice (brief-ui.tsx), a plain View with no role, so a screen-reader user who taps a note status and the
// wallet refuses hears nothing and cannot tell that signing failed. Spec 4: every control/state has a role and
// "nothing a sighted person can read is missing"; spec 1: "every state of signing" still works.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

const mockSign = jest.fn()
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@wallet-ui/react-native-kit', () => ({
  getExplorerUrl: () => 'x',
  useMobileWallet: () => ({ account: { address: 'A' }, connect: jest.fn(), getTransactionSigner: jest.fn() }),
}))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({
    client: { rpc: { getGenesisHash: () => ({ send: async () => 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' }) } },
    cluster: { id: 'solana:devnet', url: 'https://example.invalid' },
  }),
}))
jest.mock('@/features/wallet/util/execute-wallet-sign-and-send-transaction', () => ({
  executeWalletSignAndSendTransaction: (...a: unknown[]) => mockSign(...a),
}))
jest.mock('@/features/wallet/ui/wallet-ui-connect-button', () => ({ WalletUiConnectButton: () => null }))

const { BriefTeamResponse } = require('@/features/brief/brief-team-response')

test('a failed signature is announced to a screen reader as an alert', async () => {
  mockSign.mockRejectedValueOnce(new Error('user declined'))
  await render(<BriefTeamResponse eventId="sample_jup_withdrawal" team="JUP" />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText('Signing failed')).toBeTruthy())
  expect(screen.queryByRole('alert')).not.toBeNull()
})
