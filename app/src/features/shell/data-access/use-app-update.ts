import * as Updates from 'expo-updates'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

// In-app updates through EAS Update, so a new version reaches people without a download link.
// expo-updates checks once at launch by itself (checkAutomatically ON_LOAD) and applies a downloaded update at the
// next cold start. A phone that keeps the app open for days would never get there, so this also checks when the app
// comes back to the front, at most once per CHECK_EVERY_MS, and offers a restart once an update is downloaded.
// Only JavaScript and assets travel this way: a change to native code needs a new APK (runtimeVersion fingerprint).
export const CHECK_EVERY_MS = 30 * 60_000

export type AppUpdate = { ready: boolean; restarting: boolean; restart: () => void; later: () => void }

export function useAppUpdate(): AppUpdate {
  const { availableUpdate, downloadError, downloadedUpdate, isDownloading, isUpdatePending } = Updates.useUpdates()
  // "Later" hides the version it was pressed for; a newer one downloaded afterwards shows the card again. A roll back
  // keeps the earlier update in downloadedUpdate, so it is told apart by its own commit time (adversary r2).
  const rollbackKey =
    availableUpdate && String(availableUpdate.type) === 'rollback'
      ? `rollback:${availableUpdate.createdAt?.getTime?.() ?? 'pending'}`
      : null
  // A roll back only found by a check is not downloaded yet, so the version waiting is still the earlier one (adversary
  // r4). It is downloaded when it is the only thing in downloadedUpdate, or once a download finishes without an error
  // while it is the one available (Download, then DownloadCompleteWithRollback).
  const [wasDownloading, setWasDownloading] = useState(false)
  const [rollbackDone, setRollbackDone] = useState<string | null>(null)
  if (isDownloading !== wasDownloading) {
    setWasDownloading(isDownloading)
    if (wasDownloading && !isDownloading && !downloadError && rollbackKey) setRollbackDone(rollbackKey)
  }
  const rollbackReady =
    rollbackKey !== null && (String(downloadedUpdate?.type) === 'rollback' || rollbackDone === rollbackKey)
  const seen = rollbackReady
    ? rollbackKey
    : downloadedUpdate && String(downloadedUpdate.type) !== 'rollback'
      ? (downloadedUpdate.updateId ?? null)
      : null
  // A later check that finds nothing clears what the context says is waiting, but not the waiting itself: the last
  // version seen is still the one pending (adversary r3).
  const [lastSeen, setLastSeen] = useState<string | null>(null)
  if (seen !== null && seen !== lastSeen) setLastSeen(seen)
  const pendingId = seen ?? lastSeen ?? 'pending'
  // A roll back to the build this phone already runs changes nothing, so it is not offered as a new version.
  const noChange = pendingId.startsWith('rollback:') && Updates.isEmbeddedLaunch
  // Every version Later was pressed for, so a later check that finds nothing does not bring an old one back.
  const [dismissed, setDismissed] = useState<string[]>([])
  const [restarting, setRestarting] = useState(false)
  // Launch is a check (expo-updates does it), so the first one here waits CHECK_EVERY_MS from mount.
  const lastCheck = useRef(0)
  const checking = useRef(false)

  useEffect(() => {
    // Off in development and in Expo Go, where every call rejects.
    if (!Updates.isEnabled) return
    lastCheck.current = Date.now()
    const sub = AppState.addEventListener('change', (state) => {
      // A clock set back makes the time since the last check negative. A step back of more than CHECK_EVERY_MS is
      // due, so the check never goes silent until the clock catches up (adversary r1); a smaller one, such as a time
      // sync, still waits (adversary r2).
      const since = Date.now() - lastCheck.current
      if (state !== 'active' || checking.current || (since > -CHECK_EVERY_MS && since < CHECK_EVERY_MS)) return
      checking.current = true
      lastCheck.current = Date.now()
      void (async () => {
        try {
          const found = await Updates.checkForUpdateAsync()
          // A roll back to the build's own version (how a bad update is pulled) reports isAvailable false: it is
          // fetched too (adversary r1).
          if (found.isAvailable || found.isRollBackToEmbedded) await Updates.fetchUpdateAsync()
        } catch {
          // No network or the update server is down: the next launch or the next return to the app tries again.
        } finally {
          checking.current = false
        }
      })()
    })
    return () => sub.remove()
  }, [])

  return {
    later: () => setDismissed((d) => (d.includes(pendingId) ? d : [...d, pendingId])),
    ready: Updates.isEnabled && isUpdatePending && !noChange && !dismissed.includes(pendingId),
    restart: () => {
      setRestarting(true)
      // A failed reload leaves the downloaded update for the next cold start, which still applies it.
      Updates.reloadAsync().catch(() => setRestarting(false))
    },
    restarting,
  }
}
