/// <reference types="jest" />
// Adversary design r1. The Wallet tab's "Network: ..." row links to /settings/cluster. When the Settings tab
// has not been opened yet, that link makes the Settings stack start with the Cluster page alone, so there is
// no back arrow and a tap on the Settings tab only pops to the top, which is the same page. Harness as in
// adversary-r16-routing.test.tsx: the REAL root layout, the real stack layouts and the real Wallet screen
// under expo-router's testing library. Stubbed: the Settings and Cluster pages (they need a cluster store),
// native notifications, MMKV, app providers, the wallet and cluster hooks.
import { act, fireEvent } from '@testing-library/react-native'
import { renderRouter, testRouter } from 'expo-router/testing-library'
import { Text } from 'react-native'

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
  getLastNotificationResponse: () => null,
}))
const mockDisk = new Map<string, string>()
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({ getString: (k: string) => mockDisk.get(k), set: (k: string, v: string) => mockDisk.set(k, v) }),
}))
jest.mock('@/features/core/data-access/app-providers', () => ({
  AppProviders: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/brief/push/push-notifications', () => ({}))
jest.mock('@/features/shell/data-access/use-theme', () => ({
  useTheme: () => ({
    backgroundColor: '#0B0710',
    foregroundColor: '#F5F2FA',
    isDark: true,
    isLight: false,
    mutedColor: '#A29DB5',
    navigationHeaderOptions: {},
    tintColor: '#D4BBFF',
  }),
}))
jest.mock('@wallet-ui/react-native-kit', () => ({
  useMobileWallet: () => ({ account: undefined, connect: jest.fn() }),
}))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: { hide: jest.fn(), show: jest.fn() } }) }))
jest.mock('@/features/wallet/wallet-feature-account', () => ({ WalletFeatureAccount: () => null }))
jest.mock('@/features/cluster/data-access/cluster-provider', () => ({
  useAppCluster: () => ({ cluster: { id: 'solana:devnet', label: 'Devnet', url: 'https://api.devnet.solana.com' } }),
}))

const Home = () => <Text>HOME</Text>
const SettingsHome = () => <Text>SETTINGS HOME (Demo replay, alerts)</Text>
const ClusterPage = () => <Text>CLUSTER PAGE</Text>
const wallet = () => {
  const { WalletFeatureEntry } = jest.requireActual('../src/features/wallet/wallet-feature-entry')
  return <WalletFeatureEntry />
}
const make = () =>
  renderRouter(
    {
      index: Home,
      _layout: jest.requireActual('../src/app/_layout').default,
      'settings/_layout': jest.requireActual('../src/app/settings/_layout').default,
      'settings/index': SettingsHome,
      'settings/cluster': ClusterPage,
      'wallet/_layout': jest.requireActual('../src/app/wallet/_layout').default,
      'wallet/index': wallet,
      // Added with the fix: the row now opens the page inside the Wallet tab.
      'wallet/cluster': ClusterPage,
      'wallet/activity': () => <Text>ACTIVITY</Text>,
      'event/[id]': () => <Text>EVENT</Text>,
    },
    { initialUrl: '/wallet' },
  )

test('after Wallet > Network, the person can still reach the Settings page (Demo replay, alerts)', async () => {
  const s = await make()
  await s.findByText('Not connected.')
  await fireEvent.press(s.getByText('Network: Devnet'))
  await s.findByText('CLUSTER PAGE')
  // A way to the Settings page: the Settings tab itself, or leaving and coming back to it. (The stack header is
  // native and not in this tree, so the tab bar is what is checked.)
  await fireEvent.press(s.getByRole('tab', { name: 'Settings' }))
  await act(async () => {})
  if (!s.queryByText(/SETTINGS HOME/)) {
    await fireEvent.press(s.getByRole('tab', { name: 'Brief' }))
    await s.findByText('HOME')
    await fireEvent.press(s.getByRole('tab', { name: 'Settings' }))
    await act(async () => {})
  }
  expect(await s.findByText(/SETTINGS HOME/)).toBeTruthy()
})
