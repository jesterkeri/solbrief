import { createMMKV } from 'react-native-mmkv'

// Notification taps already acted on, kept on disk. Android can hand an old launch tap to a new
// process: when it restores the activity after process death, expo-notifications re-reads the
// launch intent's extras in onCreate and reports that tap again. This record is what stops it. A
// tap the app never handled (navigation failed, or the process died first) is not in it, so the
// replay opens it then, as it should. Bounded to the newest MAX_KEYS taps, the tap itself included:
// an old launch tap can act again once MAX_KEYS or more newer distinct opened taps were saved after
// it (years of a few pushes a day). Taps that only showed "Event not found" have their own record.
// Read from storage on every call, never cached in memory, so a new process sees what an old one
// saved.
// Opened on first use, inside the read and write guards: storage that cannot even be created counts
// as an unreadable record, never a crash at app start (adversary r41).
let storage: ReturnType<typeof createMMKV> | undefined
const store = () => (storage ??= createMMKV({ id: 'notification-taps' }))
// Taps known to be on disk, kept in memory too (as disk keys, newest MAX_KEYS), so a later failed
// read in this process still knows them. Dropping the oldest is safe: it is still on disk.
const inMemory = new Set<string>()
// Taps this process handled but could not save (the read or the write failed). These are never
// dropped, since nothing else remembers them. When MAX_KEYS of them pile up, the app can no longer
// tell a repeat from a new tap, so wasHandled answers 'full' for every new tap (the caller then holds
// it back rather than risk opening a delivery twice, and tells the user a restart clears it).
const unsaved = new Set<string>()
// Taps that only showed "Event not found" and could not be saved. Kept apart from `unsaved`, so they
// never fill the set that opening taps rely on (Codex day1 r8 F2), and bounded by dropping the oldest:
// forgetting one costs at most that error shown again, never an event opened twice.
const unsavedErrors = new Set<string>()
// Taps that only showed "Event not found" are saved in their own record (ERROR_KEY, newest MAX_KEYS),
// never in the record of opened taps: however many bad taps arrive, they never push an opened tap out
// of its record (adversary r45). Forgetting an old bad tap costs at most its error shown again.
const inMemoryErrors = new Set<string>()
// Opened taps are saved under 'opened'. Builds up to b1f7031 saved every handled tap, opened or bad,
// under 'handled': that record is now frozen, read and never written (Codex day1 r11). Policy: every
// key in it still counts as handled, so a tap an older build opened never opens again (at most once
// wins), and since nothing is added to it, its keys never age out and never push a newly opened tap out
// of 'opened'. Stated limit: a key an older build saved for a delivery it only showed "Event not
// found" for cannot be told from an opened one, so a later valid observation of that same delivery does
// not open (no build that ran on a device saved such a key for a delivery that could later be valid).
const KEY = 'opened'
const LEGACY_KEY = 'handled'
const ERROR_KEY = 'errors'
const MAX_KEYS = 2000
const MAX_KEY_LENGTH = 300

// The stored keys, [] when there are none or the stored value is unusable, or null when the read
// itself failed. A failed read must never be saved over the record: that would erase every older tap.
// Keys are normally short. A long one (only from unusual or hostile push data) is saved as its first
// 200 characters plus a 53-bit hash of the whole key and its length, so 2000 of them cannot fill the
// disk and a long key is still remembered across processes.
// Also used for the handler's in-process set of taps it could not open, for the same memory bound.
export const compactKey = (key: string): string => diskKey(key)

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

function load(record: string = KEY): string[] | null {
  let raw: string | undefined
  try {
    raw = store().getString(record)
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

function rememberInMemory(saved: string, set: Set<string> = inMemory): void {
  set.delete(saved)
  set.add(saved)
  if (set.size > MAX_KEYS) {
    set.delete(set.values().next().value as string)
  }
}

// true when the tap was handled, false when it was not; when the app cannot tell, why: 'unreadable'
// (the record could not be read and this process has not seen the tap) or 'full' (the record was
// read, but MAX_KEYS of this process's taps could not be saved, so new ones cannot be tracked).
export function wasHandled(key: string): boolean | 'unreadable' | 'full' {
  const saved = diskKey(key)
  if (inMemory.has(saved) || inMemoryErrors.has(saved) || unsaved.has(saved) || unsavedErrors.has(saved)) {
    return true
  }
  const stored = load()
  if (stored?.includes(saved)) {
    rememberInMemory(saved)
    return true
  }
  // The record of bad taps: one that cannot be read only means an error may show again.
  if (load(ERROR_KEY)?.includes(saved)) {
    rememberInMemory(saved, inMemoryErrors)
    return true
  }
  // The frozen record of older builds: a key there counts as handled; if it cannot be read, whether the
  // tap was handled is unknown.
  const legacy = load(LEGACY_KEY)
  if (legacy?.includes(saved)) {
    rememberInMemory(saved)
    return true
  }
  if (stored === null || legacy === null) {
    return 'unreadable'
  }
  return unsaved.size >= MAX_KEYS ? 'full' : false
}

// Throws when the write fails (after remembering the tap in this process). `errorOnly`: the tap only
// showed "Event not found"; if it cannot be saved it is kept in the bounded set of such taps.
export function markHandled(key: string, errorOnly = false): void {
  const saved = diskKey(key)
  const notSaved = () => {
    if (errorOnly) {
      unsavedErrors.delete(saved)
      unsavedErrors.add(saved)
      if (unsavedErrors.size > MAX_KEYS) {
        unsavedErrors.delete(unsavedErrors.values().next().value as string)
      }
    } else if (unsaved.size < MAX_KEYS) {
      unsaved.add(saved)
    }
  }
  const record = errorOnly ? ERROR_KEY : KEY
  const stored = load(record)
  if (stored === null) {
    notSaved()
    return
  }
  const keys = stored.filter((k) => k !== saved)
  keys.push(saved)
  try {
    store().set(record, JSON.stringify(keys.slice(-MAX_KEYS)))
  } catch (error) {
    notSaved()
    throw error
  }
  unsaved.delete(saved)
  unsavedErrors.delete(saved)
  rememberInMemory(saved, errorOnly ? inMemoryErrors : inMemory)
}
