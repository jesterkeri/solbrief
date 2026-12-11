import { createMMKV } from 'react-native-mmkv'

// Notification taps already acted on, kept on disk. Android can hand an old launch tap to a new
// process: when it restores the activity after process death, expo-notifications re-reads the
// launch intent's extras in onCreate and reports that tap again. This record is what stops it. A
// tap the app never handled (navigation failed, or the process died first) is not in it, so the
// replay opens it then, as it should. Bounded to the newest MAX_KEYS taps: an old launch tap would
// act again only after more than MAX_KEYS newer distinct taps (years of a few pushes a day).
// Read from storage on every call, never cached in memory, so a new process sees what an old one
// saved.
const storage = createMMKV({ id: 'notification-taps' })
// This process's taps, so a failed disk write still stops the same delivery acting twice.
const inMemory = new Set<string>()
const KEY = 'handled'
const MAX_KEYS = 2000
const MAX_KEY_LENGTH = 1000

// The stored keys, [] when there are none or the stored value is unusable, or null when the read
// itself failed. A failed read must never be saved over the record: that would erase every older tap.
function load(): string[] | null {
  let raw: string | undefined
  try {
    raw = storage.getString(KEY)
  } catch {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

export function wasHandled(key: string): boolean {
  return inMemory.has(key) || (load()?.includes(key) ?? false)
}

export function markHandled(key: string): void {
  inMemory.add(key)
  // Only hostile push data makes a key this long (a valid event id is at most 64 characters); keeping
  // it in memory only stops 2000 of them filling the disk.
  if (key.length > MAX_KEY_LENGTH) {
    return
  }
  const stored = load()
  if (stored === null) {
    return
  }
  const keys = stored.filter((k) => k !== key)
  keys.push(key)
  storage.set(KEY, JSON.stringify(keys.slice(-MAX_KEYS)))
}
