import { createMMKV } from 'react-native-mmkv'

// Notification taps already acted on, kept on disk. This is the second guard against Android
// replaying an old launch tap in a new process (expo-notifications re-reads the activity's intent
// extras in onCreate). The first guard is native: plugins/with-stale-notification-intent strips a
// stale launch intent before that read, so the replay does not reach JS at all. This record is
// bounded (MAX_KEYS), so on its own it does not guarantee anything for a tap older than the last
// MAX_KEYS. Read from storage on every call, never cached in memory, so a new process sees what an
// old one saved.
const storage = createMMKV({ id: 'notification-taps' })
// This process's taps, so a failed disk write still stops the same delivery acting twice.
const inMemory = new Set<string>()
const KEY = 'handled'
const MAX_KEYS = 100

function load(): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getString(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

export function wasHandled(key: string): boolean {
  return inMemory.has(key) || load().includes(key)
}

export function markHandled(key: string): void {
  inMemory.add(key)
  const keys = load().filter((k) => k !== key)
  keys.push(key)
  storage.set(KEY, JSON.stringify(keys.slice(-MAX_KEYS)))
}
