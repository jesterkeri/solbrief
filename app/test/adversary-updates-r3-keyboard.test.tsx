/// <reference types="jest" />
// Adversary, updates round 3. The setup screen and the network page in Settings have text fields, and Android resizes
// the window for the keyboard, so anything absolutely positioned from the bottom rides up over the field being typed
// in. shell-ui-tab-bar.tsx hides the bar while the keyboard is open for that reason (test/shell-tab-bar.test.tsx, "no
// bar over the keyboard"). The update card is 200 px or more tall and sits above the bar, so it lands on the field.
// Spec: the new card must not break an existing screen.
import { act, render, screen } from '@testing-library/react-native'
import { Keyboard } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

// A release build's native constants: jest-expo's stand-in reports a development client (Codex updates r1, 9).
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  isEnabled: true,
  checkForUpdateAsync: async () => ({ isAvailable: false }),
  fetchUpdateAsync: async () => ({ isNew: false }),
  reloadAsync: async () => undefined,
  useUpdates: () => ({ downloadedUpdate: { updateId: 'u1' }, isUpdatePending: true }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

test('the update card goes away while the keyboard is open, as the tab bar does, and returns after', async () => {
  const heard: Record<string, () => void> = {}
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, f) => {
    heard[name] = f as () => void
    return { remove: () => {} } as ReturnType<typeof Keyboard.addListener>
  })
  await render(<ShellUiUpdateBanner />)
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
  await act(async () => heard.keyboardDidShow?.())
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  await act(async () => heard.keyboardDidHide?.())
  expect(screen.getByText('A new version of Sol Brief is ready')).toBeTruthy()
})
