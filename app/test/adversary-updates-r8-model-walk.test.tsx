/// <reference types="jest" />
// Adversary, updates round 8. A model of the Android expo-updates native side (the update database, the selection
// policy, the state machine reducer, the launch procedure and the JS-called check and fetch) under the REAL expo-updates
// JS and the REAL card, walked at random: publish an update, publish a roll back to embedded, go offline, return to the
// front after 30 minutes, press Later, press Restart now, cold start the app. After every step the card must be showing
// exactly when the next start would run a different version than the one running, and that version was not dismissed.
// Provenance: expo-updates 58.0.24, android/.../statemachine/UpdatesStateMachine.kt (reduceContext),
// procedures/CheckForUpdateProcedure.kt, procedures/FetchUpdateProcedure.kt, procedures/StartupProcedure.kt,
// procedures/RelaunchProcedure.kt (a restart resets the context and runs no remote check),
// loader/LoaderTask.kt launchRemoteUpdateInBackground (the launch reports CheckCompleteWithRollback for any directive,
// before the selection policy has looked at it, then RemoteLoader.processRollBackToEmbeddedDirective applies the policy),
// selectionpolicy/LoaderSelectionPolicyFilterAware.kt (a manifest or a directive loads when newer than the LAUNCHED
// update) and LauncherSelectionPolicyFilterAware (the newest commit time launches).
import type { AppStateStatus } from 'react-native'
// A release build: updates are off in development (__DEV__), as they are in a development client (adversary r11).
;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false

// The testing library is required again for every session (a fresh module registry, as a new process has), so its
// automatic hooks cannot be registered inside a test.
process.env.RNTL_SKIP_AUTO_CLEANUP = 'true'

type Ctx = Record<string, any>
type Server = { kind: 'none' } | { kind: 'manifest'; id: string; commit: number } | { kind: 'rollback'; commit: number }
const mockIso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const mockWorld = {
  embeddedCommit: 100,
  db: new Map<string, number>(),
  launched: { commit: 100, id: 'E' },
  server: { kind: 'none' } as Server,
  net: true,
  failFetch: false,
  ctx: {} as Ctx,
  seq: 0,
  restartCount: 0,
  trace: [] as string[],
}
const defaults = (): Ctx => ({
  downloadProgress: 0,
  isChecking: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
  isUpdateAvailable: false,
  isUpdatePending: false,
  restartCount: mockWorld.restartCount,
})
const nextLaunch = () => {
  let best = { commit: mockWorld.embeddedCommit, id: 'E' }
  for (const [id, commit] of mockWorld.db) if (commit > best.commit) best = { commit, id }
  return best
}
const manifest = (id: string, commit: number) => ({ createdAt: mockIso(commit), id })
// UpdatesStateMachine.reduceContext
const reduce = (c: Ctx, e: any): Ctx => {
  const n: Ctx = { ...c, sequenceNumber: mockWorld.seq }
  switch (e.t) {
    case 'StartStartup':
      return { ...n, isStartupProcedureRunning: true }
    case 'EndStartup':
      return { ...n, isStartupProcedureRunning: false }
    case 'Check':
      return { ...n, isChecking: true }
    case 'CheckCompleteUnavailable':
      return {
        ...n,
        isChecking: false,
        checkError: undefined,
        latestManifest: undefined,
        rollback: undefined,
        isUpdateAvailable: false,
      }
    case 'CheckCompleteWithRollback':
      return {
        ...n,
        isChecking: false,
        checkError: undefined,
        latestManifest: undefined,
        rollback: { commitTime: mockIso(e.commit) },
        isUpdateAvailable: true,
      }
    case 'CheckCompleteWithUpdate':
      return {
        ...n,
        isChecking: false,
        checkError: undefined,
        latestManifest: e.manifest,
        rollback: undefined,
        isUpdateAvailable: true,
      }
    case 'CheckError':
      return { ...n, isChecking: false, checkError: { message: 'offline' } }
    case 'Download':
      return { ...n, downloadProgress: 0, isDownloading: true }
    case 'DownloadCompleteUnavailable':
      return { ...n, isDownloading: false, downloadError: undefined, isUpdatePending: false, downloadProgress: 1 }
    case 'DownloadCompleteWithRollback':
      return { ...n, isDownloading: false, downloadError: undefined, isUpdatePending: true, downloadProgress: 1 }
    case 'DownloadCompleteWithUpdate':
      return {
        ...n,
        isDownloading: false,
        downloadError: undefined,
        downloadProgress: 1,
        latestManifest: e.manifest,
        downloadedManifest: e.manifest,
        rollback: undefined,
        isUpdatePending: true,
        isUpdateAvailable: true,
      }
    case 'DownloadError':
      return { ...n, isDownloading: false, downloadError: { message: 'download failed' } }
    default:
      throw new Error(`event ${e.t}`)
  }
}
const toJs = (c: Ctx): Ctx => {
  const o: Ctx = { ...c }
  for (const k of ['latestManifest', 'downloadedManifest']) {
    if (o[k]) {
      o[`${k}String`] = JSON.stringify(o[k])
      delete o[k]
    }
  }
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]
  return o
}
let emitter: (e: any) => void = () => {}
const send = (e: any) => {
  mockWorld.seq++
  mockWorld.ctx = reduce(mockWorld.ctx, e)
  emitter({ context: toJs(mockWorld.ctx), type: 'test' })
}
// Policy: a manifest or a directive loads when newer than the launched update.
const shouldLoadNew = (commit: number) => commit > mockWorld.launched.commit
const applyDirective = (commit: number) => {
  if (!shouldLoadNew(commit)) return false
  mockWorld.embeddedCommit = commit
  return true
}

const mockApi = { applyDirective, iso: mockIso, manifest, send, shouldLoadNew, toJs }

jest.mock('expo-updates/build/ExpoUpdates', () => ({
  __esModule: true,
  default: {
    addListener: () => ({ remove: () => {} }),
    checkAutomatically: 'ALWAYS',
    get initialContext() {
      return mockApi.toJs(mockWorld.ctx)
    },
    // Updates.createdAt: the commit time of the update this process runs.
    get commitTime() {
      return mockApi.iso(mockWorld.launched.commit)
    },
    get isEmbeddedLaunch() {
      return mockWorld.launched.id === 'E'
    },
    isEnabled: true,
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false, // a release build (Codex updates r1, 9)
    // CheckForUpdateProcedure
    checkForUpdateAsync: async () => {
      mockApi.send({ t: 'Check' })
      const s = mockWorld.server
      if (!mockWorld.net) {
        mockApi.send({ t: 'CheckError' })
        throw new Error('offline')
      }
      if (s.kind === 'rollback') {
        if (mockApi.shouldLoadNew(s.commit)) {
          mockApi.send({ commit: s.commit, t: 'CheckCompleteWithRollback' })
          return { isAvailable: false, isRollBackToEmbedded: true }
        }
      } else if (s.kind === 'manifest' && mockApi.shouldLoadNew(s.commit)) {
        const m = mockApi.manifest(s.id, s.commit)
        mockApi.send({ manifest: m, t: 'CheckCompleteWithUpdate' })
        return { isAvailable: true, isRollBackToEmbedded: false, manifestString: JSON.stringify(m) }
      }
      mockApi.send({ t: 'CheckCompleteUnavailable' })
      return { isAvailable: false, isRollBackToEmbedded: false }
    },
    // FetchUpdateProcedure
    fetchUpdateAsync: async () => {
      mockApi.send({ t: 'Download' })
      const s = mockWorld.server
      if (!mockWorld.net || mockWorld.failFetch) {
        mockApi.send({ t: 'DownloadError' })
        throw new Error('download failed')
      }
      if (s.kind === 'rollback') {
        if (mockApi.applyDirective(s.commit)) {
          mockApi.send({ t: 'DownloadCompleteWithRollback' })
          return { isNew: false, isRollBackToEmbedded: true }
        }
      } else if (s.kind === 'manifest' && mockApi.shouldLoadNew(s.commit)) {
        mockWorld.db.set(s.id, s.commit)
        const m = mockApi.manifest(s.id, s.commit)
        mockApi.send({ manifest: m, t: 'DownloadCompleteWithUpdate' })
        return { isNew: true, isRollBackToEmbedded: false, manifestString: JSON.stringify(m) }
      }
      mockApi.send({ t: 'DownloadCompleteUnavailable' })
      return { isNew: false, isRollBackToEmbedded: false }
    },
    reload: async () => {},
  },
}))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

// A small seeded generator, so a failing walk can be replayed.
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

type Session = {
  card: () => boolean
  foreground: () => Promise<void>
  later: () => Promise<void>
  restart: () => Promise<void>
  end: () => void
  dismissed: Set<string>
}

async function startSession(coldStart: boolean, early = false): Promise<Session> {
  jest.resetModules()
  const rn = require('@testing-library/react-native')
  const { AppState } = require('react-native')
  let onChange: ((s: AppStateStatus) => void) | null = null
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, h: (s: AppStateStatus) => void) => {
    onChange = h
    return { remove: () => (onChange = null) }
  }) as never)
  const { emitTestStateChangeEvent } = require('expo-updates/build/UpdatesEmitter')
  emitter = emitTestStateChangeEvent
  const { CHECK_EVERY_MS } = require('@/features/shell/data-access/use-app-update')
  const { ShellUiUpdateBanner } = require('@/features/shell/ui/shell-ui-update-banner')
  const launch = async (wrap: (f: () => Promise<void>) => Promise<void>) => {
    // LoaderTask: the launch's own check, after the layout mounted.
    const s = mockWorld.server
    await wrap(async () => {
      send({ t: 'Check' })
      if (!mockWorld.net) send({ t: 'CheckError' })
      else if (s.kind === 'rollback') {
        send({ commit: s.commit, t: 'CheckCompleteWithRollback' })
        // The launch loads through the same RemoteLoader as a fetch, so a fault that fails every fetch fails it too
        // (LoaderTask.kt and RemoteLoader.kt:138-148 catch it and report nothing; Codex updates r1, 3).
        if (!mockWorld.failFetch) applyDirective(s.commit)
      } else if (s.kind === 'manifest' && shouldLoadNew(s.commit)) {
        const m = manifest(s.id, s.commit)
        send({ manifest: m, t: 'CheckCompleteWithUpdate' })
        send({ t: 'Download' })
        if (mockWorld.failFetch) send({ t: 'DownloadError' })
        else {
          mockWorld.db.set(s.id, s.commit)
          send({ manifest: m, t: 'DownloadCompleteWithUpdate' })
        }
      } else send({ t: 'CheckCompleteUnavailable' })
      send({ t: 'EndStartup' })
    })
  }
  if (coldStart && early) await launch((f) => f())
  const view = await rn.render(<ShellUiUpdateBanner />)
  if (coldStart && !early) await launch((f) => rn.act(f))
  const text = 'A new version of Sol Brief is ready'
  return {
    card: () => rn.screen.queryByText(text) !== null,
    dismissed: new Set(),
    end: () => view.unmount(),
    foreground: async () => {
      jest.spyOn(Date, 'now').mockReturnValue(Date.now() + CHECK_EVERY_MS)
      await rn.act(async () => {
        onChange?.('background')
        onChange?.('active')
      })
      await rn.act(async () => {})
      await rn.act(async () => {})
    },
    later: async () => {
      await rn.fireEvent.press(rn.screen.getByText('Later'))
    },
    restart: async () => {
      await rn.fireEvent.press(rn.screen.getByText('Restart now'))
    },
  }
}

const bootWorld = () => {
  mockWorld.embeddedCommit = 100
  mockWorld.db = new Map()
  mockWorld.launched = { commit: 100, id: 'E' }
  mockWorld.server = { kind: 'none' }
  mockWorld.net = true
  mockWorld.failFetch = false
  mockWorld.seq = 0
  mockWorld.restartCount = 0
  mockWorld.trace = []
  mockWorld.ctx = reduce(defaults(), { t: 'StartStartup' })
}
// A cold start: a new process, the launched update is the newest one in the database, the state machine is new.
const coldBoot = () => {
  mockWorld.launched = nextLaunch()
  mockWorld.seq = 0
  mockWorld.ctx = reduce(defaults(), { t: 'StartStartup' })
}
// RelaunchProcedure: the launched update is the newest one, the context is reset (restartCount + 1), no remote check.
const relaunch = () => {
  mockWorld.launched = nextLaunch()
  mockWorld.restartCount++
  mockWorld.seq++
  mockWorld.ctx = { ...defaults(), sequenceNumber: mockWorld.seq }
}
const versionKey = () => {
  const n = nextLaunch()
  return n.id === 'E' ? `E@${mockWorld.embeddedCommit}` : n.id
}

afterEach(() => jest.restoreAllMocks())

const REPOINT = process.env.R8_REPOINT === '1'
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1)
test.each(SEEDS)(
  'seed %i: the card shows exactly when the next start runs a different, undismissed version',
  async (seed) => {
    const rand = rng(seed * 7919)
    bootWorld()
    let clock = 1_000
    let n = 0
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-19T00:00:00Z'))
    coldBoot()
    let session = await startSession(true)
    const expectCard = (step: string) => {
      mockWorld.trace.push(step)
      const nextId = nextLaunch().id
      const changed = nextId !== mockWorld.launched.id
      const want = changed && !session.dismissed.has(versionKey())
      const seen = {
        card: session.card(),
        step: mockWorld.trace.join(' > '),
        world: {
          launched: mockWorld.launched,
          next: nextLaunch(),
          key: versionKey(),
          dismissed: [...session.dismissed],
          server: mockWorld.server,
        },
      }
      if (seen.card !== want) throw new Error(`card ${seen.card}, wanted ${want}: ${JSON.stringify(seen)}`)
    }
    expectCard('boot')
    for (let i = 0; i < 14; i++) {
      const pick = Math.floor(rand() * (REPOINT ? 11 : 10))
      if (pick <= 1) {
        clock += 1000
        mockWorld.server = { commit: clock, id: `u${++n}`, kind: 'manifest' }
        mockWorld.trace.push(`publish ${n}`)
        await session.foreground()
        expectCard('foreground')
      } else if (pick === 2) {
        clock += 1000
        mockWorld.server = { commit: clock, kind: 'rollback' }
        mockWorld.trace.push('publish rollback')
        await session.foreground()
        expectCard('foreground')
      } else if (pick === 3) {
        mockWorld.net = !mockWorld.net
        mockWorld.trace.push(`net ${mockWorld.net}`)
      } else if (pick === 4) {
        mockWorld.failFetch = !mockWorld.failFetch
        mockWorld.trace.push(`failFetch ${mockWorld.failFetch}`)
      } else if (pick <= 6) {
        await session.foreground()
        expectCard('foreground')
      } else if (pick === 7) {
        if (session.card()) {
          const key = versionKey()
          await session.later()
          session.dismissed.add(key)
          expectCard('later')
        }
      } else if (pick === 8) {
        if (session.card()) {
          session.end()
          relaunch()
          session = await startSession(false)
          expectCard('restart')
        }
      } else {
        session.end()
        coldBoot()
        session = await startSession(true)
        expectCard('coldstart')
      }
    }
    session.end()
  },
)

// Spec: "Once a new version has downloaded, a card above the tab bar says so". The phone runs a downloaded update (u1,
// commit 1000). The channel is pointed at a branch whose newest entry is a roll back to embedded made BEFORE u1 (commit
// 900). At launch expo-updates reports CheckCompleteWithRollback for any directive (LoaderTask.kt:341-343), then its
// selection policy refuses to apply it, because it is not newer than the running update (LoaderSelectionPolicyFilterAware
// shouldLoadRollBackToEmbeddedDirective: directive.commitTime.after(launchedUpdate.commitTime)). Nothing is stored, the
// next start runs u1 again, and Restart now would run u1 again. No card may be offered.
test.each([true, false])(
  'a roll back older than the running update is not offered (events before mount: %s)',
  async (early) => {
    bootWorld()
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-19T00:00:00Z'))
    mockWorld.db.set('u1', 1000)
    coldBoot()
    expect(mockWorld.launched).toEqual({ commit: 1000, id: 'u1' })
    mockWorld.server = { commit: 900, kind: 'rollback' }
    const session = await startSession(true, early)
    // The model of the native side: nothing was stored, the next start runs the same update.
    expect(nextLaunch()).toEqual({ commit: 1000, id: 'u1' })
    expect(session.card()).toBe(false)
    session.end()
  },
)
