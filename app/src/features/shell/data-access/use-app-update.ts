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
  const { isUpdatePending } = Updates.useUpdates()
  const [dismissed, setDismissed] = useState(false)
  const [restarting, setRestarting] = useState(false)
  // Launch is a check (expo-updates does it), so the first one here waits CHECK_EVERY_MS from mount.
  const lastCheck = useRef(0)
  const checking = useRef(false)

  useEffect(() => {
    // Off in development and in Expo Go, where every call rejects.
    if (!Updates.isEnabled) return
    lastCheck.current = Date.now()
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || checking.current || Date.now() - lastCheck.current < CHECK_EVERY_MS) return
      checking.current = true
      lastCheck.current = Date.now()
      void (async () => {
        try {
          const found = await Updates.checkForUpdateAsync()
          if (found.isAvailable) await Updates.fetchUpdateAsync()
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
    later: () => setDismissed(true),
    ready: Updates.isEnabled && isUpdatePending && !dismissed,
    restart: () => {
      setRestarting(true)
      // A failed reload leaves the downloaded update for the next cold start, which still applies it.
      Updates.reloadAsync().catch(() => setRestarting(false))
    },
    restarting,
  }
}
