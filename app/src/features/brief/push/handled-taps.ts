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
// This process's taps (as disk keys, same bound), so a failed disk write still stops the same
// delivery acting twice. Also holds taps found on disk, so a later failed read in this process
// still knows them.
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
  if (key.length <= MAX_KEY_LENGTH) {
    return key
  }
  // JSON round trip makes a real copy: in V8 a slice can keep the whole long key alive behind it.
  return JSON.parse(JSON.stringify(`${key.slice(0, 200)}#${cyrb53(key)}:${key.length}`)) as string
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

function rememberInMemory(saved: string): void {
  inMemory.delete(saved)
  inMemory.add(saved)
  if (inMemory.size > MAX_KEYS) {
    inMemory.delete(inMemory.values().next().value as string)
  }
}

// true when the tap was handled, false when it was not, null when the record could not be read and
// this process has not seen the tap: the app then cannot tell a replay from a fresh tap.
export function wasHandled(key: string): boolean | null {
  const saved = diskKey(key)
  if (inMemory.has(saved)) {
    return true
  }
  const stored = load()
  if (stored === null) {
    return null
  }
  if (stored.includes(saved)) {
    rememberInMemory(saved)
    return true
  }
  return false
}

export function markHandled(key: string): void {
  const saved = diskKey(key)
  rememberInMemory(saved)
  const stored = load()
  if (stored === null) {
    return
  }
  const keys = stored.filter((k) => k !== saved)
  keys.push(saved)
  storage.set(KEY, JSON.stringify(keys.slice(-MAX_KEYS)))
}
