/// <reference types="jest" />
// Adversary, updates round 6. The REAL expo-updates JS (useUpdates and its reducer) over a replaced native module that
// behaves as the Android one does. Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt
// (reduceContext), procedures/CheckForUpdateProcedure.kt, procedures/FetchUpdateProcedure.kt,
// selectionpolicy/LoaderSelectionPolicyFilterAware.kt (a manifest loads when newer than the LAUNCHED update; a roll back
// directive loads when its commit time is after the LAUNCHED update's) and loader/Loader.kt (an already downloaded
// update is returned as it is). Whole foreground cycles (check, then fetch, as use-app-update.ts runs them) over several
// 30 minute returns to the app, with an update, a newer update, a roll back and failures in turn.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

type Ctx = Record<string, unknown>
const mockWorld = {
  ctx: {} as Ctx,
  seq: 0,
  launchedCommit: 1000,
  server: { kind: 'none' } as
    | { kind: 'none' }
    | { kind: 'manifest'; id: string; commit: number }
    | { kind: 'rollback'; commit: number }
    | { kind: 'error' },
  downloaded: new Set<string>(),
  failFetch: false,
}
const mockIso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const mockManifest = (id: string, commit: number) => ({ id, createdAt: mockIso(commit) })
let emitter: (e: { context: Ctx; type: string }) => void = () => {}
const mockPush = (patch: Ctx, keep: string[] = []) => {
  const next: Ctx = { ...mockWorld.ctx, ...patch, sequenceNumber: ++mockWorld.seq }
  for (const k of keep) if (!(k in patch)) delete next[k]
  mockWorld.ctx = next
  const c = { ...next }
  for (const k of ['latestManifest', 'downloadedManifest']) {
    if (c[k]) {
      c[`${k}String`] = JSON.stringify(c[k])
      delete c[k]
    }
  }
  emitter({ context: c, type: 'test' })
}
const fresh = (): Ctx => ({
  downloadProgress: 0,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
  restartCount: 0,
  sequenceNumber: 0,
})

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'ALWAYS',
    get initialContext() {
      return mockWorld.ctx
    },
    isEnabled: true,
    isEmbeddedLaunch: false,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
    // CheckForUpdateProcedure
    checkForUpdateAsync: async () => {
      mockPush({ isChecking: true })
      const s = mockWorld.server
      if (s.kind === 'error') {
        mockPush({ isChecking: false, checkError: { message: 'offline' } })
        throw new Error('offline')
      }
      if (s.kind === 'rollback' && s.commit > mockWorld.launchedCommit) {
        mockPush({
          isChecking: false,
          checkError: undefined,
          latestManifest: undefined,
          rollback: { commitTime: mockIso(s.commit) },
          isUpdateAvailable: true,
        })
        return { isAvailable: false, isRollBackToEmbedded: true }
      }
      if (s.kind === 'manifest' && s.commit > mockWorld.launchedCommit) {
        mockPush({
          isChecking: false,
          checkError: undefined,
          latestManifest: mockManifest(s.id, s.commit),
          rollback: undefined,
          isUpdateAvailable: true,
        })
        return { isAvailable: true, manifestString: JSON.stringify(mockManifest(s.id, s.commit)) }
      }
      mockPush({
        isChecking: false,
        checkError: undefined,
        latestManifest: undefined,
        rollback: undefined,
        isUpdateAvailable: false,
      })
      return { isAvailable: false, isRollBackToEmbedded: false }
    },
    // FetchUpdateProcedure
    fetchUpdateAsync: async () => {
      mockPush({ isDownloading: true, downloadProgress: 0 })
      const s = mockWorld.server
      if (mockWorld.failFetch || s.kind === 'error') {
        mockPush({ isDownloading: false, downloadError: { message: 'download failed' } })
        throw new Error('download failed')
      }
      if (s.kind === 'rollback' && s.commit > mockWorld.launchedCommit) {
        mockPush({ isDownloading: false, downloadError: undefined, isUpdatePending: true, downloadProgress: 1 })
        return { isNew: false, isRollBackToEmbedded: true }
      }
      if (s.kind === 'manifest' && s.commit > mockWorld.launchedCommit) {
        mockWorld.downloaded.add(s.id)
        const m = mockManifest(s.id, s.commit)
        mockPush({
          isDownloading: false,
          downloadError: undefined,
          downloadProgress: 1,
          latestManifest: m,
          downloadedManifest: m,
          rollback: undefined,
          isUpdatePending: true,
          isUpdateAvailable: true,
        })
        return { isNew: true, manifestString: JSON.stringify(m) }
      }
      mockPush({ isDownloading: false, downloadError: undefined, isUpdatePending: false, downloadProgress: 1 })
      return { isNew: false, isRollBackToEmbedded: false }
    },
    reload: async () => {},
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { emitTestStateChangeEvent, resetLatestContext } = require('expo-updates/build/UpdatesEmitter')
const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
emitter = (e) => emitTestStateChangeEvent(e)

let onChange: ((s: AppStateStatus) => void) | null
let now: number
beforeEach(() => {
  mockWorld.ctx = fresh()
  mockWorld.seq = 0
  resetLatestContext()
  mockWorld.launchedCommit = 1000
  mockWorld.server = { kind: 'none' }
  mockWorld.downloaded = new Set()
  mockWorld.failFetch = false
  onChange = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  now = Date.parse('2026-12-19T00:00:00Z')
  jest.spyOn(Date, 'now').mockImplementation(() => now)
})
afterEach(() => jest.restoreAllMocks())

const card = () => screen.queryByText('A new version of Sol Brief is ready')
// A return to the app after 30 minutes: the check and the fetch run, events reach React as they would.
const foreground = async () => {
  now += CHECK_EVERY_MS
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
}

test('the same version found again by every later check keeps its card hidden after Later', async () => {
  await render(<ShellUiUpdateBanner />)
  mockWorld.server = { kind: 'manifest', id: 'u1', commit: 2000 }
  await foreground()
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  for (let i = 0; i < 3; i++) {
    await foreground()
    expect(card()).toBeNull()
  }
})

test('a newer version, then a roll back, then a newer one again: each shows the card once Later was pressed on the last', async () => {
  await render(<ShellUiUpdateBanner />)
  mockWorld.server = { kind: 'manifest', id: 'u1', commit: 2000 }
  await foreground()
  await fireEvent.press(screen.getByText('Later'))
  mockWorld.server = { kind: 'manifest', id: 'u2', commit: 3000 }
  await foreground()
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  mockWorld.server = { kind: 'rollback', commit: 4000 }
  await foreground()
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  await foreground()
  expect(card()).toBeNull()
  mockWorld.server = { kind: 'manifest', id: 'u3', commit: 5000 }
  await foreground()
  expect(card()).toBeTruthy()
})

test('a failed download and a failed check change nothing about a version that is ready', async () => {
  await render(<ShellUiUpdateBanner />)
  mockWorld.server = { kind: 'manifest', id: 'u1', commit: 2000 }
  await foreground()
  expect(card()).toBeTruthy()
  mockWorld.server = { kind: 'manifest', id: 'u2', commit: 3000 }
  mockWorld.failFetch = true
  await foreground()
  expect(card()).toBeTruthy()
  mockWorld.server = { kind: 'error' }
  await foreground()
  expect(card()).toBeTruthy()
  await fireEvent.press(screen.getByText('Later'))
  mockWorld.failFetch = false
  mockWorld.server = { kind: 'manifest', id: 'u2', commit: 3000 }
  await foreground()
  expect(card()).toBeTruthy()
})
