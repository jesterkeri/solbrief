import { useSyncExternalStore } from 'react'

import { store } from '@/features/brief/data/store'

// The one request open in the wallet app. It lives outside the screens, so a second tap, another button or a
// screen that was left and opened again cannot start another while it is open (Codex design r1 F1, F2).
type WalletRequest = { eventId?: string; kind: 'connect' | 'disconnect' | 'sign'; status?: string }

const $open = store<WalletRequest | null>(null)
export const useWalletRequest = () => useSyncExternalStore($open.subscribe, $open.get)

// A wallet that never answers must not block every button until the app restarts. By then a transaction made for
// the first request is too old for the network to accept.
export const GIVE_UP_MS = 150_000

// Runs the job, or does nothing when a request is already open.
export async function oneWalletRequest(request: WalletRequest, job: () => Promise<void>): Promise<void> {
  if ($open.get()) return
  $open.set(request)
  const release = () => {
    if ($open.get() === request) $open.set(null)
  }
  const timer = setTimeout(release, GIVE_UP_MS)
  try {
    await job()
  } finally {
    clearTimeout(timer)
    release()
  }
}
