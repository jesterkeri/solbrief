import { useEffect, useSyncExternalStore } from 'react'
import { createMMKV, type MMKV } from 'react-native-mmkv'

import { EMPTY_PROFILE, parseProfile, type Profile, type ReplayPersona } from './profile'

// A tiny store (no nanostores: it is ESM-only, which the jest routing tests cannot load).
export function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      for (const s of subs) s()
    },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
  }
}

const KEY = 'profile:v1'
// Opened on first use, so nothing touches the disk until the profile is first read.
let disk: MMKV | undefined
const storage = () => (disk ??= createMMKV({ id: 'solbrief-profile' }))

function load(): Profile {
  try {
    const s = storage().getString(KEY)
    return s ? parseProfile(JSON.parse(s)) : EMPTY_PROFILE
  } catch {
    return EMPTY_PROFILE
  }
}

export const $profile = store<Profile>(load())

export function saveProfile(next: Profile) {
  const clean = parseProfile(next)
  $profile.set(clean)
  try {
    storage().set(KEY, JSON.stringify(clean))
  } catch {
    // The brief still works for this session; it is asked again on the next start.
  }
}

export const useProfile = (): Profile => useSyncExternalStore($profile.subscribe, $profile.get)

// Demo replay is a mode of the Brief tab, not saved: restarting the app returns to the user's own brief.
export const $replay = store<ReplayPersona | null>(null)
export const useReplay = () => useSyncExternalStore($replay.subscribe, $replay.get)

// True while the setup is on the Brief tab, which then hides the tab bar.
const $inSetup = store(false)
export const useInSetup = () => useSyncExternalStore($inSetup.subscribe, $inSetup.get)
export function useHideTabBar() {
  useEffect(() => {
    $inSetup.set(true)
    return () => $inSetup.set(false)
  }, [])
}
