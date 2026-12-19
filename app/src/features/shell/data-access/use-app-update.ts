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
// A check and fetch that has not answered by then is let go, so it cannot stop every later check (Codex updates r1, 6).
// Native runs its calls one after another, so a new one waits behind a stuck one; the interval keeps that to one call
// per CHECK_EVERY_MS, and each still runs if the stuck one ever ends.
export const GIVE_UP_MS = 2 * 60_000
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
// own version ("rollback:" and the directive's commit time). Only answers that show native stored it set it:
//   - fetchUpdateAsync's own result (isNew with its manifest, or isRollBackToEmbedded), and
//   - an update native downloaded by itself at launch (downloadedUpdate appears or changes, with isUpdatePending).
// The rest of the state (a roll back only seen by a check, a fetch that applied nothing, a launch snapshot) is not
// proof of what the next start runs (Codex updates r1, 1 to 3), so it never sets or clears it. A fetch that applies
// nothing leaves the last stored one waiting, as native does (Codex updates r1, 2).
const rollbackId = (commitTime: unknown) => {
  const ms = typeof commitTime === 'string' ? Date.parse(commitTime) : NaN
  return `rollback:${Number.isFinite(ms) ? ms : 'unknown'}`
}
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
const steady = () => (typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : Date.now())

export function useAppUpdate(): AppUpdate {
  const { availableUpdate, downloadedUpdate, isStartupProcedureRunning, isUpdatePending } = Updates.useUpdates()
  const live = updatesLive()
  // An update native downloaded by itself and is waiting to start.
  const nativeId =
    isUpdatePending && downloadedUpdate && String(downloadedUpdate.type) !== 'rollback'
      ? notRunning(downloadedUpdate.updateId)
      : null
  const [waiting, setWaiting] = useState<string | null>(nativeId)
  // Followed on change only: a later render with the same downloaded update (say beside a stored roll back) does not
  // take the roll back's place (adversary r5).
  const [lastNativeId, setLastNativeId] = useState(nativeId)
  if (nativeId !== lastNativeId) {
    setLastNativeId(nativeId)
    if (nativeId) setWaiting(nativeId)
  }

  const [dismissed, setDismissed] = useState<string[]>([])
  const [restarting, setRestarting] = useState(false)
  // The version whose restart failed: the latch is the session's, the words are that version's (adversary updates r15).
  const [failedFor, setFailedFor] = useState<string | null>(null)
  const check = useRef<() => void>(() => {})

  useEffect(() => {
    // Off in development, in a development client and in Expo Go, where every call rejects.
    if (!updatesLive()) return
    // Launch is a check (expo-updates does it), so the first one here waits CHECK_EVERY_MS from mount.
    let wall = Date.now()
    let mono = steady()
    let busy = false
    let off = false
    let mounted = true
    // A check still out when the screen goes keeps no timer alive behind it (adversary updates r14).
    let giveUp: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      if (busy || off) return
      busy = true
      wall = Date.now()
      mono = steady()
      let settled = false
      const release = () => {
        if (!settled) busy = false
        settled = true
      }
      const timer = setTimeout(release, GIVE_UP_MS)
      giveUp = timer
      void (async () => {
        try {
          const found = await Updates.checkForUpdateAsync()
          // A roll back to the build's own version (how a bad update is pulled) reports isAvailable false: it is
          // fetched too (adversary r1).
          if (!found.isAvailable && !found.isRollBackToEmbedded) return
          const seen = Updates.latestContext?.rollback?.commitTime
          const got = await Updates.fetchUpdateAsync()
          if (!mounted) return
          if (got.isRollBackToEmbedded) setWaiting(rollbackId(Updates.latestContext?.rollback?.commitTime ?? seen))
          else if (got.isNew) {
            const id = notRunning((got.manifest as { id?: unknown } | undefined)?.id)
            if (id) setWaiting(id)
          }
        } catch (e) {
          // A development client says so on the first call: no more calls this session.
          if ((e as { code?: unknown } | null)?.code === 'ERR_NOT_AVAILABLE_IN_DEV_CLIENT') off = true
          // Otherwise no network or the update server is down: the next launch or the next return tries again.
        } finally {
          clearTimeout(timer)
          release()
        }
      })()
    }
    check.current = run
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Math.max(Date.now() - wall, steady() - mono) >= CHECK_EVERY_MS) run()
    })
    return () => {
      mounted = false
      clearTimeout(giveUp)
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
    if (!launchSawRollback || askedAfterLaunch.current) return
    askedAfterLaunch.current = true
    check.current()
  }, [launchSawRollback])

  // A roll back to the build this phone already runs changes nothing, so it is not offered as a new version.
  const noChange = !!waiting?.startsWith('rollback:') && Updates.isEmbeddedLaunch
  return {
    failed: failedFor !== null && failedFor === waiting,
    later: () => {
      if (waiting) setDismissed((d) => (d.includes(waiting) ? d : [...d, waiting]))
    },
    ready: live && waiting !== null && !noChange && !dismissed.includes(waiting),
    restart: () => {
      if (restarting || failedFor !== null) return
      const tried = waiting ?? ''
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
