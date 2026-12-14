/// <reference types="jest" />
// Adversary round 18. Spec rule 8: the settings screen shows the app version. Replacing the lookup with a
// constant 'unknown' left every test green (mutation). Mocked: constants, router link, theme, UI kit, icons.
import { render, screen } from '@testing-library/react-native'

// Settings and the event page read the on-phone profile (MMKV, a native module jest cannot load).
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { name: 'Sol Brief', version: '9.8.7' } },
}))
jest.mock('expo-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }))
jest.mock('@expo/vector-icons/Ionicons', () => () => null)
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ tintColor: '#00f' }) }))
jest.mock('@/features/shell/ui/shell-ui-page', () => ({
  ShellUiPage: ({ children }: { children: React.ReactNode }) => children,
}))
jest.mock('@/features/shell/ui/shell-ui-theme-switcher', () => ({ ShellUiThemeSwitcher: () => null }))
jest.mock('heroui-native/card', () => {
  const { Text, View } = jest.requireActual('react-native')
  const Card = ({ children }: { children: React.ReactNode }) => <View>{children}</View>
  Card.Title = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  Card.Description = ({ children }: { children: React.ReactNode }) => <Text>{children}</Text>
  return { Card }
})

import { SettingsFeatureEntry } from '@/features/settings/settings-feature-entry'

test('the settings screen shows the app name and version from the app config', async () => {
  await render(<SettingsFeatureEntry />)
  expect(screen.getByText('Sol Brief v9.8.7')).toBeTruthy()
})
