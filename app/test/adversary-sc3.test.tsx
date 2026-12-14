/// <reference types="jest" />
// Adversary sc3 against feat/app-screens 225c0f4. Harness as in brief-screens.test.tsx. Rules under test
// (lead's later rules, superseding the spec): feed-only build, no text may promise a notification or alert;
// a region is "Region: X", never "Open to ..."; after a successful signature the card shows the signed status.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import type { ReactNode } from 'react'

const mockSign = jest.fn()
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, navigate: jest.fn() },
  useLocalSearchParams: () => ({}),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/brief/push/push-notifications', () => ({ registerForPushNotifications: jest.fn() }))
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

process.env.EXPO_PUBLIC_API_URL = 'https://api.example.invalid'
// Real backend output of GET /brief?replay=1&token=JUP&hold=BONK:500 (feat/brief-api a297fc5).
const market = require('./fixtures/brief-replay-market.json')
global.fetch = jest.fn(async () => ({ json: async () => market, ok: true, status: 200 })) as unknown as typeof fetch

const { BriefFeatureEvent } = require('@/features/brief/brief-feature-event')
const { BriefFeatureReplay } = require('@/features/brief/brief-feature-replay')
const { BriefTeamResponse } = require('@/features/brief/brief-team-response')
const { $replay } = require('@/features/brief/data/profile-store')
const { REPLAY_PERSONAS } = require('@/features/brief/data/profile')

let qc: QueryClient
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
const texts = (node: unknown): string[] =>
  typeof node === 'string'
    ? [node]
    : Array.isArray(node)
      ? node.flatMap(texts)
      : node && typeof node === 'object' && 'children' in node
        ? texts((node as { children: unknown }).children)
        : []
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mockSign.mockReset()
})
afterEach(() => qc.clear())

test('Demo replay event page (JUP withdrawal) says nothing about an alert or notification', async () => {
  $replay.set(REPLAY_PERSONAS[0])
  await render(wrap(<BriefFeatureEvent eventId="sample_jup_withdrawal" />))
  expect(await screen.findByText('What waited')).toBeTruthy()
  const all = texts(screen.toJSON()).join(' | ')
  expect(all).not.toMatch(/alert|notif/i)
})

test('the Demo replay batch says "Region: X", never "open to ..."', async () => {
  await render(<BriefFeatureReplay />)
  const all = texts(screen.toJSON()).join(' | ')
  expect(all).not.toMatch(/open to/i)
})

test('after a successful signature a failed second attempt still shows the signed status', async () => {
  mockSign.mockResolvedValueOnce('sig1111111111111111111111111111').mockRejectedValueOnce(new Error('user declined'))
  await render(<BriefTeamResponse eventId="sample_jup_withdrawal" team="JUP" />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText(/Update signed/)).toBeTruthy())
  await fireEvent.press(screen.getByText('Not us'))
  await waitFor(() => expect(screen.getByText(/Signing failed/)).toBeTruthy())
  // The first memo is on chain; the card must still show that status, not only the pre-signing text.
  expect(texts(screen.toJSON()).join(' | ')).toMatch(/Update signed|Investigating\. Signed/)
})

// Codex screens r2 F1: a connected wallet proves control of that wallet, not that it speaks for the team.
test('a signed note is shown as your own demo note, never as the team saying it', async () => {
  mockSign.mockResolvedValueOnce('sig1111111111111111111111111111')
  await render(<BriefTeamResponse eventId="sample_jup_withdrawal" team="JUP" />)
  await fireEvent.press(screen.getByText('Investigating'))
  await waitFor(() => expect(screen.getByText(/Update signed/)).toBeTruthy())
  const all = texts(screen.toJSON()).join(' | ')
  expect(all).toMatch(/You signed: Investigating/)
  expect(all).not.toMatch(/team says/i)
})

// Codex screens r3 F1: the connected wallet is the fee payer, so the card never says nothing is spent.
test('the signing card says the wallet pays the devnet fee, never that no funds move', async () => {
  await render(<BriefTeamResponse eventId="sample_jup_withdrawal" team="JUP" />)
  const all = texts(screen.toJSON()).join(' | ')
  expect(all).toMatch(/your wallet pays the devnet network fee/)
  expect(all).not.toMatch(/no funds|free|costs nothing/i)
})

// Codex screens r4 F2: no team identity is checked, so the card never says a note shows the team's intent.
test('before signing, the card does not claim a note shows whether the event was planned', async () => {
  await render(<BriefTeamResponse eventId="sample_jup_withdrawal" team="JUP" />)
  const all = texts(screen.toJSON()).join(' | ')
  expect(all).toMatch(/does not check who signed a note/)
  expect(all).not.toMatch(/whether it was planned/i)
})
