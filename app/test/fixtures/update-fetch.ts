/// <reference types="jest" />
// The app's own foreground check, for tests that replace expo-updates' native module (Codex updates r1, 1 to 3).
// Once the launch is over, the only check and fetch on the phone are the ones use-app-update.ts starts when the app
// comes back to the front, so a test that moves the native state through a check or a download does it here: 31
// minutes on, the app returns to the front, the native check replays its state events and answers, then the fetch
// replays its own and answers, as the Android state machine does (expo-updates 58.0.24, CheckProcedure and
// FetchUpdateProcedure).
// A test file wires its native mock to `native`:
//   checkForUpdateAsync: () => require('./fixtures/update-fetch').native.check(),
//   fetchUpdateAsync: () => require('./fixtures/update-fetch').native.fetch(),
// and calls installForeground() in beforeEach, before render.
import { act } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

type Answer = Record<string, unknown>
export const native = {
  check: async (): Promise<Answer> => ({ isAvailable: false, isRollBackToEmbedded: false }),
  fetch: async (): Promise<Answer> => ({ isNew: false, isRollBackToEmbedded: false }),
}

let onChange: ((s: AppStateStatus) => void) | null = null
let now = Date.parse('2026-12-19T00:00:00Z')
export function installForeground() {
  onChange = null
  native.check = async () => ({ isAvailable: false, isRollBackToEmbedded: false })
  native.fetch = async () => ({ isNew: false, isRollBackToEmbedded: false })
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, h) => {
    onChange = h as (s: AppStateStatus) => void
    return { remove: () => (onChange = null) } as ReturnType<typeof AppState.addEventListener>
  })
  jest.spyOn(Date, 'now').mockImplementation(() => now)
}

// What a check found, as checkForUpdateAsync answers it.
export const FOUND_ROLLBACK = { isAvailable: false, isRollBackToEmbedded: true }
export const FOUND_NOTHING = { isAvailable: false, isRollBackToEmbedded: false }
export const foundUpdate = (manifest: Answer) => ({ isAvailable: true, isRollBackToEmbedded: false, manifest })
// What a fetch stored, as fetchUpdateAsync answers it.
export const STORED_ROLLBACK = { isNew: false, isRollBackToEmbedded: true }
export const STORED_NOTHING = { isNew: false, isRollBackToEmbedded: false }
export const storedUpdate = (manifest: Answer) => ({ isNew: true, isRollBackToEmbedded: false, manifest })

type Step = { events?: (() => void)[]; answer?: Answer; error?: Error }
// One foreground check. The fetch step is left out when the check finds nothing. `fetch` may be a function that is
// called once the check has answered, so a test can look at the screen between the two (see checkThenHold).
export async function foregroundCheck(check: Step, fetch?: Step) {
  native.check = async () => {
    check.events?.forEach((e) => e())
    if (check.error) throw check.error
    return check.answer ?? FOUND_NOTHING
  }
  native.fetch = async () => {
    fetch?.events?.forEach((e) => e())
    if (fetch?.error) throw fetch.error
    return fetch?.answer ?? STORED_NOTHING
  }
  now += 31 * 60_000
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
}

// A foreground check whose fetch is held until release() is called, so the screen can be read while it runs.
export async function checkThenHold(check: Step, fetchEvents: (() => void)[] = []) {
  let release: (fetch: Step) => Promise<void> = async () => {}
  native.check = async () => {
    check.events?.forEach((e) => e())
    return check.answer ?? FOUND_NOTHING
  }
  native.fetch = () => {
    fetchEvents.forEach((e) => e())
    return new Promise<Answer>((resolve, reject) => {
      release = async (fetch: Step) => {
        await act(async () => {
          fetch.events?.forEach((e) => e())
          if (fetch.error) reject(fetch.error)
          else resolve(fetch.answer ?? STORED_NOTHING)
        })
        await act(async () => {})
      }
    })
  }
  now += 31 * 60_000
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
  return (fetch: Step) => release(fetch)
}

// The app comes back to the front 31 minutes on, with the native check and fetch left as the test set them.
export async function returnToFront() {
  now += 31 * 60_000
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
}

// The app comes back to the front only a minute on, before a check is due by time (Codex updates r2, 4).
export async function returnSoon() {
  now += 60_000
  await act(async () => {
    onChange?.('background')
    onChange?.('active')
  })
  await act(async () => {})
}
