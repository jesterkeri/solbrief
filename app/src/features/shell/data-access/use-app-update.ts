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

const rollbackId = (ms: number | undefined) => `rollback:${ms !== undefined && Number.isFinite(ms) ? ms : 'pending'}`
// A roll back the launch's own check found, read from a context where the launch is over. expo-updates stores it for
// the next start right away, with no download and no Download event, so isUpdatePending never turns true for it
// (adversary r6; expo-updates 58 Android LoaderTask.launchRemoteUpdateInBackground and StartupProcedure). Every later
// check comes from this hook, after it subscribes, and a restart clears the context, so until then a roll back in the
// context, with the launch over, is that one.
// The launch reports every roll back it finds but stores only one newer than the update running now (adversary r8;
// LoaderSelectionPolicyFilterAware.shouldLoadRollBackToEmbeddedDirective), so an older one changes nothing.
const storedAtLaunch = (ms: number | undefined) =>
  ms === undefined || !Number.isFinite(ms) || !Updates.createdAt || ms > Updates.createdAt.getTime()
const launchRollbackIn = (c: typeof Updates.latestContext | undefined) =>
  c?.rollback &&
  c.isStartupProcedureRunning === false &&
  !c.isDownloading &&
  !c.downloadError &&
  storedAtLaunch(Date.parse(c.rollback.commitTime))
    ? rollbackId(Date.parse(c.rollback.commitTime))
    : null
const manifestId = (m: unknown) =>
  m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string' ? (m as { id: string }).id : null

// Off in development (__DEV__) and wherever expo-updates is off.
const updatesLive = () => Updates.isEnabled && !__DEV__

export function useAppUpdate(): AppUpdate {
  const {
    availableUpdate,
    downloadError,
    downloadedUpdate,
    isDownloading,
    isStartupProcedureRunning,
    isUpdatePending,
  } = Updates.useUpdates()
  // Which version is downloaded and waiting for the next start, followed event by event, never from one render's
  // context: a check that finds nothing clears the context's roll back but not the waiting roll back (adversary r5),
  // a roll back only found is not downloaded (adversary r4), and Download and DownloadCompleteWithRollback can reach
  // React in one render, so only the events themselves show that a download finished (adversary r5). A roll back
  // keeps the earlier update in downloadedManifest, so it is told apart by its own commit time (adversary r2).
  // A roll back the launch's own check found (see launchRollbackIn), at render or later.
  const [launchRollback, setLaunchRollback] = useState<string | null>(() => launchRollbackIn(Updates.latestContext))
  const [pendingId, setPendingId] = useState<string>(() => {
    const rb = availableUpdate && String(availableUpdate.type) === 'rollback' ? availableUpdate : null
    if (downloadedUpdate && String(downloadedUpdate.type) !== 'rollback') return downloadedUpdate.updateId ?? 'pending'
    if (launchRollback) return launchRollback
    return rb && isUpdatePending ? rollbackId(rb.createdAt?.getTime?.()) : 'pending'
  })
  // The launch can end after the first render and before the listener below subscribes (adversary r7), so the rendered
  // context is read too. Only until this hook starts a check of its own: after that a roll back in it may be one only
  // found, not stored.
  const [checkedHere, setCheckedHere] = useState(false)
  const renderedLaunchRb =
    !checkedHere &&
    availableUpdate &&
    String(availableUpdate.type) === 'rollback' &&
    isStartupProcedureRunning === false &&
    !isDownloading &&
    !downloadError &&
    storedAtLaunch(availableUpdate.createdAt?.getTime?.())
      ? rollbackId(availableUpdate.createdAt?.getTime?.())
      : null
  if (renderedLaunchRb && renderedLaunchRb !== launchRollback) {
    setLaunchRollback(renderedLaunchRb)
    if (pendingId === 'pending') setPendingId(renderedLaunchRb)
  }
  // A new update in downloadedUpdate is also read from the render, where it is the same update the events name.
  const renderedId =
    downloadedUpdate && String(downloadedUpdate.type) !== 'rollback' ? (downloadedUpdate.updateId ?? null) : null
  const [lastRenderedId, setLastRenderedId] = useState(renderedId)
  if (renderedId !== lastRenderedId) {
    setLastRenderedId(renderedId)
    if (renderedId) setPendingId(renderedId)
  }
  useEffect(() => {
    let downloading = Updates.latestContext?.isDownloading === true
    let downloadedId = manifestId(Updates.latestContext?.downloadedManifest)
    let starting = Updates.latestContext?.isStartupProcedureRunning === true
    // Absent where expo-updates is stubbed out (some tests); the context alone then decides, as before.
    const sub = Updates.addUpdatesStateChangeListener?.(({ context: c }) => {
      const rb = c.rollback ? rollbackId(Date.parse(c.rollback.commitTime)) : null
      const id = manifestId(c.downloadedManifest)
      // A new update downloaded.
      if (id && id !== downloadedId) setPendingId(id)
      // A download that finished without an error while a roll back was the answer: the roll back is downloaded.
      else if (downloading && !c.isDownloading && !c.downloadError && rb) setPendingId(rb)
      // The launch ended with a roll back its check found: stored for the next start (see launchRollback).
      else if (
        starting &&
        !c.isStartupProcedureRunning &&
        rb &&
        !c.isDownloading &&
        !c.downloadError &&
        storedAtLaunch(Date.parse(c.rollback!.commitTime))
      ) {
        setPendingId(rb)
        setLaunchRollback(rb)
      }
      // Nothing else downloaded and a roll back waiting.
      else if (!id && rb && c.isUpdatePending) setPendingId(rb)
      downloadedId = id ?? downloadedId
      downloading = c.isDownloading
      starting = c.isStartupProcedureRunning
    })
    return () => sub?.remove()
  }, [])
  // A roll back to the build this phone already runs changes nothing, so it is not offered as a new version.
  const noChange = pendingId.startsWith('rollback:') && Updates.isEmbeddedLaunch
  // Every version Later was pressed for, so a later check that finds nothing does not bring an old one back.
  const [dismissed, setDismissed] = useState<string[]>([])
  const [restarting, setRestarting] = useState(false)
  // Launch is a check (expo-updates does it), so the first one here waits CHECK_EVERY_MS from mount.
  const lastCheck = useRef(0)
  const checking = useRef(false)

  useEffect(() => {
    // Off in development and in Expo Go, where every call rejects. A development client reports isEnabled true but
    // rejects every update call, so __DEV__ turns it off too (adversary r11).
    if (!updatesLive()) return
    lastCheck.current = Date.now()
    const sub = AppState.addEventListener('change', (state) => {
      // A clock set back makes the time since the last check negative. A step back of more than CHECK_EVERY_MS is
      // due, so the check never goes silent until the clock catches up (adversary r1); a smaller one, such as a time
      // sync, still waits (adversary r2).
      const since = Date.now() - lastCheck.current
      if (state !== 'active' || checking.current || (since > -CHECK_EVERY_MS && since < CHECK_EVERY_MS)) return
      checking.current = true
      lastCheck.current = Date.now()
      setCheckedHere(true)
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

  // An update this hook saw downloaded stays waiting for the next start even when a later fetch finds nothing and turns
  // isUpdatePending off (DownloadCompleteUnavailable; adversary r9), until the app runs it.
  const downloadedWaiting =
    pendingId !== 'pending' && !pendingId.startsWith('rollback:') && pendingId !== Updates.updateId
  return {
    later: () => setDismissed((d) => (d.includes(pendingId) ? d : [...d, pendingId])),
    ready:
      updatesLive() &&
      (isUpdatePending || downloadedWaiting || pendingId === launchRollback) &&
      !noChange &&
      !dismissed.includes(pendingId),
    restart: () => {
      setRestarting(true)
      // A failed reload leaves the downloaded update for the next cold start, which still applies it.
      Updates.reloadAsync().catch(() => setRestarting(false))
    },
    restarting,
  }
}
