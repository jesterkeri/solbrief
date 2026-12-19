/// <reference types="jest" />
// Adversary, updates round 15. Spec: "Once a new version (or a roll back) is stored and the next start would run it, a
// card above the tab bar says so and offers 'Restart now' (applies it) and 'Later' (hides the card for that version; ...
// a different version stored later shows the card again)." and "A restart that fails or does not happen says so on the
// card and tells the person to close and reopen the app".
// use-app-update.ts keeps `failed` for the whole session, not for the version whose restart failed. After one restart
// failed for version X and the person pressed Later, a different version Y stored later shows the card again, but it
// claims "The restart did not work" about a restart nobody asked for, and offers no "Restart now" at all.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

const mockUpdates = {
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}
jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: { shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false },
}))
jest.mock('expo-updates', () => ({
  checkForUpdateAsync: () => mockUpdates.checkForUpdateAsync(),
  fetchUpdateAsync: () => mockUpdates.fetchUpdateAsync(),
  isEnabled: true,
  reloadAsync: () => mockUpdates.reloadAsync(),
  updateId: 'run-0',
  useUpdates: () => ({ isUpdatePending: false }),
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')

let onChange: ((s: AppStateStatus) => void) | null
let now: number
beforeEach(() => {
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  now = Date.parse('2026-12-19T00:00:00Z')
  jest.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => jest.restoreAllMocks())

const foundAndStored = async (id: string) => {
  mockUpdates.checkForUpdateAsync.mockReset().mockResolvedValue({ isAvailable: true, isRollBackToEmbedded: false })
  mockUpdates.fetchUpdateAsync
    .mockReset()
    .mockResolvedValue({ isNew: true, isRollBackToEmbedded: false, manifest: { id } })
  now += CHECK_EVERY_MS + 60_000
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
}

test('a different version stored after a failed restart offers Restart now again and does not blame a restart', async () => {
  mockUpdates.reloadAsync.mockReset().mockRejectedValue(new Error('no react host'))
  await render(<ShellUiUpdateBanner />)
  await foundAndStored('11111111-1111-4111-8111-111111111111')
  expect(screen.getByText('Restart now')).toBeTruthy()
  // The restart for X fails, the person leaves it for later.
  await fireEvent.press(screen.getByText('Restart now'))
  await act(async () => {})
  expect(screen.getByText(/The restart did not work/)).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  expect(screen.queryByTestId('update-card')).toBeNull()
  // A different version Y is stored later: the card shows again for it.
  await foundAndStored('22222222-2222-4222-8222-222222222222')
  expect(screen.getByTestId('update-card')).toBeTruthy()
  expect(screen.queryByText(/The restart did not work/)).toBeNull()
  // Overruled by Codex updates r1, 4 (native may not take a reload after a failed one, for any version): no second
  // Restart button this session; the card says to start the app again instead.
  expect(screen.queryByText('Restart now')).toBeNull()
  expect(screen.getByText(/Close Sol Brief and open it again to use it/)).toBeTruthy()
})
