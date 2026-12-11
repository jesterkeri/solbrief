import { createMMKV } from 'react-native-mmkv'

// Notification taps already acted on, kept on disk. Android replays the launch tap when it restores
// the app from Recents after the process was killed (expo-notifications re-reads the activity's
// intent extras in onCreate), so a memory-only record would reopen an old card in the new process.
// Read from storage on every call, never cached in memory, so a new process sees what an old one saved.
const storage = createMMKV({ id: 'notification-taps' })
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
  return load().includes(key)
}

export function markHandled(key: string): void {
  const keys = load().filter((k) => k !== key)
  keys.push(key)
  storage.set(KEY, JSON.stringify(keys.slice(-MAX_KEYS)))
}
