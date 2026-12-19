import * as Updates from 'expo-updates'
import ExpoUpdatesNative from 'expo-updates/build/ExpoUpdates'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

// In-app updates through EAS Update, so a new version reaches people without a download link.
// expo-updates checks once at launch by itself (checkAutomatically ON_LOAD) and applies a downloaded update at the
// next cold start. A phone that keeps the app open for days would never get there, so this also checks when the app
// comes back to the front, at most once per CHECK_EVERY_MS, and offers a restart once an update is stored.
// Only JavaScript and assets travel this way: a change to native code needs a new APK (runtimeVersion fingerprint).
export const CHECK_EVERY_MS = 30 * 60_000
// Native runs its calls one after another, so while a check or download is out, any later call would only wait behind
// it (Codex updates r2, 3): none is sent until it answers. One stuck in native stops the checks until the app starts
// again (expo-updates checks at launch); a slow download that does finish lets them go on (adversary updates r17).
// A restart that has not happened by then did not work (Codex updates r1, 4): the app is still here to say so.
export const RESTART_GIVE_UP_MS = 15_000

export type AppUpdate = {
  // A restart of the version on the card was asked for and did not happen: starting the app again applies it instead.
  failed: boolean
  // A restart failed this session (for this version or an earlier one): native may not take another reload
  // (Codex updates r1, 4), so the card does not offer one, and says to start the app again.
  noRestart: boolean
  later: () => void
  ready: boolean
  restart: () => void
  restarting: boolean
}

// What a restart would start instead of the version running now: a new update (its id) or a roll back to the build's
// own version ("rollback:" and the directive's commit time). Android starts the stored version with the latest commit
// time (a roll back gives the build's own version the directive's), not the last one downloaded, so a version stored
// later with an earlier time does not take the place of the one waiting (Codex updates r2, 1). Only answers that show
// native stored it set it:
//   - fetchUpdateAsync's own result (isNew with its manifest, or isRollBackToEmbedded), and
//   - an update native downloaded by itself at launch (downloadedUpdate appears or changes, with isUpdatePending).
// The rest of the state (a roll back only seen by a check, a fetch that applied nothing, a launch snapshot) is not
// proof of what the next start runs (Codex updates r1, 1 to 3), so it never sets or clears it. A fetch that applies
// nothing leaves the last stored one waiting, as native does (Codex updates r1, 2).
type Candidate = { at: number | null; id: string }
const time = (t: unknown) => {
  const ms = t instanceof Date ? t.getTime() : typeof t === 'string' ? Date.parse(t) : NaN
  return Number.isFinite(ms) ? ms : null
}
const rollback = (commitTime: unknown): Candidate => {
  const at = time(commitTime)
  return { at, id: `rollback:${at ?? 'unknown'}` }
}
// Whether Android would start `next` rather than `now`. With a time missing on either side it cannot be told, and the
// last one stored is taken, as before.
const startsBefore = (next: Candidate, now: Candidate | null) =>
  now === null || next.at === null || now.at === null || next.at >= now.at
// The same version as the one running is not new (Codex updates r1, 8). Update ids are UUIDs; expo-updates gives the
// running one in lower case.
const notRunning = (id: unknown) =>
  typeof id === 'string' && id !== '' && id.toLowerCase() !== Updates.updateId ? id.toLowerCase() : null

// A development client reports isEnabled true but rejects every update call; its native constants say so
// (shouldDeferToNativeForAPIMethodAvailabilityInDevelopment), whatever mode the JavaScript was bundled in (Codex
// updates r1, 9). __DEV__ covers a development bundle anywhere (adversary r11).
const devClient = () => {
  try {
    return ExpoUpdatesNative?.shouldDeferToNativeForAPIMethodAvailabilityInDevelopment === true
  } catch {
    return false
  }
}
const updatesLive = () => Updates.isEnabled && !__DEV__ && !devClient()

// Time that only moves forward, where the platform has it. Deep sleep does not count in it, so the wall clock is read
// too: the larger of the two is the time since the last check. A clock set back cannot make a check due, and setting
// it back and forth again cannot either (Codex updates r1, 7); a clock set ahead looks like a long sleep, which is due.
// So each change of the phone's clock ahead can bring one check sooner than 30 minutes (Codex updates r2, 5): a check
// costs one small request and changes nothing unless a version is published, and counting deep sleep matters more.
const steady = () => (typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now())

export function useAppUpdate(): AppUpdate {
  const { availableUpdate, downloadedUpdate, isStartupProcedureRunning, isUpdatePending } = Updates.useUpdates()
  const live = updatesLive()
  // An update native downloaded by itself and is waiting to start.
  const nativeId =
    isUpdatePending && downloadedUpdate && String(downloadedUpdate.type) !== 'rollback'
      ? notRunning(downloadedUpdate.updateId)
      : null
  const nativeAt = nativeId ? time(downloadedUpdate?.createdAt) : null
  const [candidate, setCandidate] = useState<Candidate | null>(nativeId ? { at: nativeAt, id: nativeId } : null)
  // Every version native stored this session, in order. Which one Android starts also depends on filters the server
  // can change between downloads, which the app cannot read (Codex updates r3, 3), so Later hides the card only until
  // native stores a version it had not stored before: then there is something new to start, whichever it picks.
  const [stored, setStored] = useState<string[]>(nativeId ? [nativeId] : [])
  const offer = (next: Candidate) => {
    setCandidate((now) => (startsBefore(next, now) ? next : now))
    setStored((ids) => (ids.includes(next.id) ? ids : [...ids, next.id]))
  }
  // Followed on change only: a later render with the same downloaded update (say beside a stored roll back) does not
  // take the roll back's place (adversary r5).
  const [lastNativeId, setLastNativeId] = useState(nativeId)
  if (nativeId !== lastNativeId) {
    setLastNativeId(nativeId)
    if (nativeId) offer({ at: nativeAt, id: nativeId })
  }
  const waiting = candidate?.id ?? null

  // How many versions native had stored when Later was pressed.
  const [laterAt, setLaterAt] = useState(0)
  const [restarting, setRestarting] = useState(false)
  // How many versions were stored when a restart failed: the latch is the session's, the words are for what was waiting
  // then (adversary updates r15).
  const [failedFor, setFailedFor] = useState<number | null>(null)
  const check = useRef<() => void>(() => {})
  // Confirmations of the launch's roll back still allowed: the first, and one more at a return to the front if that
  // one fails (offline), whenever that is (Codex updates r2, 4). One is used up only when a check really starts, so a
  // return while the first is still out keeps the retry for later (Codex updates r3, 4).
  const confirm = useRef(0)
  // The app's own checks: after one has gone out, a roll back in the state is that check's, not the launch's
  // (adversary updates r18).
  const checked = useRef(false)
  // Native's launch check and download hold its queue until they finish, so no check is sent meanwhile (adversary
  // updates r18).
  const starting = useRef(isStartupProcedureRunning === true)
  useEffect(() => {
    starting.current = isStartupProcedureRunning === true
  }, [isStartupProcedureRunning])

  useEffect(() => {
    // Off in development, in a development client and in Expo Go, where every call rejects.
    if (!updatesLive()) return
    // Launch is a check (expo-updates does it), so the first one here waits CHECK_EVERY_MS from mount.
    let wall = Date.now()
    let mono = steady()
    let busy = false
    let off = false
    let mounted = true
    const run = () => {
      if (busy || off || starting.current) return
      busy = true
      if (confirm.current > 0) confirm.current -= 1
      checked.current = true
      wall = Date.now()
      mono = steady()
      void (async () => {
        try {
          const found = await Updates.checkForUpdateAsync()
          // A roll back to the build's own version (how a bad update is pulled) reports isAvailable false: it is
          // fetched too (adversary r1).
          if (!found.isAvailable && !found.isRollBackToEmbedded) {
            confirm.current = 0
            return
          }
          const seen = Updates.latestContext?.rollback?.commitTime
          const got = await Updates.fetchUpdateAsync()
          confirm.current = 0
          if (!mounted) return
          if (got.isRollBackToEmbedded) offer(rollback(Updates.latestContext?.rollback?.commitTime ?? seen))
          else if (got.isNew) {
            const manifest = got.manifest as { createdAt?: unknown; id?: unknown } | undefined
            const id = notRunning(manifest?.id)
            if (id) offer({ at: time(manifest?.createdAt), id })
          }
        } catch (e) {
          // A development client says so on the first call: no more calls this session.
          if ((e as { code?: unknown } | null)?.code === 'ERR_NOT_AVAILABLE_IN_DEV_CLIENT') off = true
          // Otherwise no network or the update server is down: the next launch or the next return tries again.
        } finally {
          busy = false
        }
      })()
    }
    check.current = run
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      // The launch's roll back is asked about once more, at a return; after that the 30 minutes apply (adversary
      // updates r17).
      if (confirm.current > 0 || Math.max(Date.now() - wall, steady() - mono) >= CHECK_EVERY_MS) run()
    })
    return () => {
      mounted = false
      check.current = () => {}
      sub.remove()
    }
  }, [])

  // The launch's own check found a roll back. Whether native stored it cannot be read from the state (Codex updates
  // r1, 3), so this checks once, right away: the fetch's own answer says. A roll back while the build's own version
  // runs changes nothing and is not asked about.
  const launchSawRollback =
    live &&
    isStartupProcedureRunning === false &&
    !!availableUpdate &&
    String(availableUpdate.type) === 'rollback' &&
    !Updates.isEmbeddedLaunch
  const askedAfterLaunch = useRef(false)
  // Restart's give-up timer goes with the screen too (adversary updates r14).
  const restartGiveUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(restartGiveUp.current), [])
  useEffect(() => {
    if (!launchSawRollback || askedAfterLaunch.current || checked.current) return
    askedAfterLaunch.current = true
    confirm.current = 2
    check.current()
  }, [launchSawRollback])

  // A roll back to the build this phone already runs changes nothing, so it is not offered as a new version.
  const noChange = !!waiting?.startsWith('rollback:') && Updates.isEmbeddedLaunch
  return {
    failed: failedFor !== null && failedFor === stored.length,
    later: () => setLaterAt(stored.length),
    ready: live && waiting !== null && !noChange && stored.length > laterAt,
    restart: () => {
      if (restarting || failedFor !== null) return
      const tried = stored.length
      setRestarting(true)
      // A reload that fails, or never comes, leaves the update for the next cold start, which still applies it. Native
      // may not take another reload after a failed one (Codex updates r1, 4), so the card then says to start the app
      // again instead of offering the button twice.
      const timer = setTimeout(() => {
        setRestarting(false)
        setFailedFor(tried)
      }, RESTART_GIVE_UP_MS)
      restartGiveUp.current = timer
      Updates.reloadAsync().catch(() => {
        clearTimeout(timer)
        setRestarting(false)
        setFailedFor(tried)
      })
    },
    noRestart: failedFor !== null,
    restarting,
  }
}
