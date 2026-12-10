import { useSyncExternalStore } from 'react'

// What happened to the most recent notification tap, shown on the Notification test screen so a
// failed deep link can be diagnosed from a screenshot (no device logs needed). Keys, never values.
export type LastTap = {
  action: string
  at: string
  contentKeys: string[]
  eventId: string
  remoteKeys: string[]
  result: string
  source: string
}

let current: LastTap | null = null
const listeners = new Set<() => void>()

export function setLastTap(tap: LastTap) {
  current = tap
  for (const l of listeners) l()
}

export function useLastTap(): LastTap | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
