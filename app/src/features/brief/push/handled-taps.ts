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
const MAX_KEY_LENGTH = 300

// The stored keys, [] when there are none or the stored value is unusable, or null when the read
// itself failed. A failed read must never be saved over the record: that would erase every older tap.
// Keys are normally short. A long one (only from unusual or hostile push data) is saved as its first
// 200 characters plus a 53-bit hash of the whole key and its length, so 2000 of them cannot fill the
// disk and a long key is still remembered across processes.
function diskKey(key: string): string {
  return key.length <= MAX_KEY_LENGTH ? key : `${key.slice(0, 200)}#${cyrb53(key)}:${key.length}`
}

// cyrb53, a public-domain 53-bit string hash (not cryptographic; only needs to avoid accidental clashes).
function cyrb53(text: string): number {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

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
  return inMemory.has(key) || (load()?.includes(diskKey(key)) ?? false)
}

export function markHandled(key: string): void {
  inMemory.add(key)
  const stored = load()
  if (stored === null) {
    return
  }
  const saved = diskKey(key)
  const keys = stored.filter((k) => k !== saved)
  keys.push(saved)
  storage.set(KEY, JSON.stringify(keys.slice(-MAX_KEYS)))
}
