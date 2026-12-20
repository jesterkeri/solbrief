/// <reference types="jest" />
// Adversary, updates round 8. Spec: "Nothing runs where updates are off (development, Expo Go); no error or crash
// there." The REAL expo-updates JS over a native module that is off: isEnabled false, and an initial context that is
// absent or empty (the disabled controller has no state machine), with pending flags that must not matter.
import { AppState } from 'react-native'
import { render, screen } from '@testing-library/react-native'

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'NEVER',
    initialContext: undefined,
    isEmbeddedLaunch: false,
    isEnabled: false,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false,
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

test('with updates off and no state context, the card renders nothing and no listener or check is set up', async () => {
  const add = jest.spyOn(AppState, 'addEventListener')
  await render(<ShellUiUpdateBanner />)
  expect(screen.queryByText('A new version of Sol Brief is ready')).toBeNull()
  expect(add).not.toHaveBeenCalled()
})
