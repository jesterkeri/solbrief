import * as Notifications from 'expo-notifications'
import { useRootNavigationState, useRouter } from 'expo-router'
import { useEffect } from 'react'
import { Alert } from 'react-native'

import { isValidEventId } from '@/features/brief/memo/solbrief-memo'
import { compactKey, markHandled, wasHandled } from '@/features/brief/push/handled-taps'
import { setLastTap, setShownTap, showTap, type TapShown } from '@/features/brief/push/last-tap'
import {
  dataContainersOk,
  describeResponse,
  type Field,
  fieldFromResponse,
  snapshot,
} from '@/features/brief/push/notification-event-id'

// A tapped notification carries { eventId } in its data. Open that exact event card.
// Expo Router's documented pattern: the tap that launched the app (getLastNotificationResponse, kept
// until cleared) plus taps while it runs (addNotificationResponseReceivedListener). Both start only
// once the root navigator is ready, so a cold-start tap is not navigated into the void.
// Read everything the handler needs from the response in one place. Expo always gives a string
// identifier and action (or none) and a numeric date; a response with any other type is malformed and must not
// navigate, even with a valid eventId. A hostile object (throwing getter, proxy) makes this throw,
// and the caller treats that as malformed too.
// "Event not found" across readable and unreadable observations of one notification (Codex day1 r10
// F1). An unreadable observation reveals at most the notification's identity (its string identifier and
// its date, when that is a finite number), not its payload. So: an unreadable one is shown once per
// identity, and not after a readable bad observation of that identity; a readable bad one is shown once
// per full key (identifier, date, eventId, pushId) as before, and not after an unreadable observation of
// its identity. Distinct readable deliveries sharing an identity still each show their error. Stated
// limit: an unreadable observation is merged with every bad observation of its identity. The prefixes
// keep these keys apart from those of taps that open, so an error never stops a later valid one opening.
function identityKey(kind: 'error-id' | 'error-unreadable', identifier: string, date: number | undefined): string {
  return JSON.stringify([kind, identifier, date !== undefined && Number.isFinite(date) ? date : null])
}

function readTap(response: Notifications.NotificationResponse) {
  const identifier: unknown = response?.notification?.request?.identifier
  const date: unknown = response?.notification?.date
  const identifierOk = identifier == null || typeof identifier === 'string'
  const dateOk = date == null || (typeof date === 'number' && Number.isFinite(date))
  const action: unknown = response?.actionIdentifier
  const actionOk = action == null || typeof action === 'string'
  const event = fieldFromResponse(response, 'eventId')
  const push = fieldFromResponse(response, 'pushId')
  // Read here too (not only for the diagnostic), so a field that throws makes the whole tap unreadable.
  const described = describeResponse(response)
  const key = JSON.stringify([
    identifierOk ? (identifier ?? null) : null,
    dateOk ? (date ?? null) : null,
    keyPart(event),
    keyPart(push),
  ])
  // Expo gives every real tap an identifier and a date. A bad tap (one that only shows "Event not
  // found") without either cannot be told apart from other bad taps, so it is not deduped.
  const identified = typeof identifier === 'string' || (dateOk && typeof date === 'number')
  // The key builds up to 196ccf0 saved for this tap (an invalid field as null, a null field as absent),
  // read from the same copy: such a build may have saved it in the frozen record (adversary r49c).
  const legacyKey = JSON.stringify([
    identifierOk ? (identifier ?? null) : null,
    dateOk ? (date ?? null) : null,
    fieldFromResponse(response, 'eventId', true).value ?? null,
    fieldFromResponse(response, 'pushId', true).value ?? null,
  ])
  return {
    legacyKey,
    // The notification's identity, when it has a string identifier (Codex day1 r10 F1).
    identity:
      typeof identifier === 'string' ? { identifier, date: typeof date === 'number' ? date : undefined } : undefined,
    hasIdentifier: typeof identifier === 'string',
    described,
    eventId: event.value,
    eventIdInvalid: event.state === 'invalid',
    identified,
    key,
    // A missing pushId is fine (a push sent by hand); an invalid one is not.
    pushOk: push.state !== 'invalid',
    source: event.source,
    containersOk: dataContainersOk(response),
    wellFormed: identifierOk && dateOk && actionOk && dataContainersOk(response),
  }
}

// An invalid field gets a marker no real value can equal (real values are strings), so a bad tap
// never shares a key with a good one.
function keyPart(field: Field) {
  return field.state === 'invalid' ? { invalid: true } : (field.value ?? null)
}

function safeDescribe(response: Notifications.NotificationResponse) {
  try {
    return describeResponse(response)
  } catch {
    return { action: null, contentKeys: null, remoteKeys: null }
  }
}

// Deliveries showing "Could not open the event" in this process (held back, or navigation failed), as
// compact keys, newest PENDING_MAX. When expo-notifications delivers one again it is handled again (it
// may open now), but it never shows a second alert; Try again always shows its result. Opening it
// removes it.
const pending = new Set<string>()
const PENDING_MAX = 2000
function setPending(key: string) {
  const k = compactKey(key)
  pending.delete(k)
  pending.add(k)
  if (pending.size > PENDING_MAX) {
    pending.delete(pending.values().next().value as string)
  }
}

// A tap that would open, as first observed, cut down to what opening it needs: the delivery's compact
// key, its valid event id (at most 64 characters) and the diagnostic already formatted. Its size is
// bounded whatever the push held, so a Try again alert keeps nothing else of the push alive (Codex
// day1 r7 F3).
type Seen = { eventId: string; key: string; shown: TapShown }

// The openers of the effects running now, one per mounted instance of the hook, newest last. Try again
// calls the newest, so an alert shown before the effect re-ran or the hook remounted still works while
// any instance is mounted; with none mounted it does nothing.
type Opener = (seen: Seen, retry: boolean) => void
const live: Opener[] = []

// The app never clears expo-notifications' last response: that slot holds the newest tap, not
// necessarily the one just handled, so clearing it could erase a newer tap still waiting to open
// (adversary r35). A handled tap seen there again is recognised by its key and does nothing.

// Saving the record is a guard, not the action: if storage fails, the tap still counts as opened.
function remember(key: string, errorOnly = false) {
  try {
    markHandled(key, errorOnly)
  } catch (error) {
    console.warn('Could not record a handled notification tap', error)
  }
}

export function useNotificationDeepLink() {
  const router = useRouter()
  const ready = !!useRootNavigationState()?.key

  useEffect(() => {
    if (!ready) {
      return
    }
    // Opens a tap that would open, first time or from Try again, unless it was already handled or the
    // app cannot tell (held back with "Could not open the event").
    const open: Opener = (seen, retry) => {
      const { eventId, key, shown } = seen
      const record = (result: string) => setShownTap(shown, new Date().toISOString(), result)
      // One alert per delivery: a repeat sighting of one already showing its alert stays quiet. Try
      // again acts on the same observation: the Seen taken the first time.
      const cannotOpenOnce = (message: string) => {
        const alreadyShown = pending.has(compactKey(key))
        setPending(key)
        if (retry || !alreadyShown) {
          Alert.alert('Could not open the event', message, [
            { style: 'cancel', text: 'Cancel' },
            { onPress: () => live.at(-1)?.(seen, true), text: 'Try again' },
          ])
        }
      }
      const handled = wasHandled(key)
      if (handled === true) {
        return
      }
      if (handled === 'unreadable') {
        // The app cannot tell whether this tap was already opened (the record could not be read and
        // this process has not seen it), so it may be Android replaying an old launch tap. Not
        // opening it is the safer mistake: the user sees why and can try again. If storage stays
        // broken, taps keep showing this message instead of opening.
        record('tap record unreadable')
        cannotOpenOnce('The app could not check whether this notification was already opened.')
        return
      }
      if (handled === 'full') {
        // The record was read, but this process could not save its last taps, so it cannot tell a
        // new tap from a repeat. Try again cannot clear that; a restart does (it starts with an empty
        // unsaved set, at the stated risk that one of those unsaved taps opens once more).
        record('too many taps could not be saved')
        cannotOpenOnce(
          'The app could not save its record of recent notification taps, so it cannot tell whether this one is new. Restart the app to open it.',
        )
        return
      }
      try {
        // expo-router queues the navigation; a throw here is what counts as failed. The routing
        // tests check the queued action really shows the card.
        router.navigate({ params: { id: eventId }, pathname: '/event/[id]' })
      } catch (error) {
        // Whatever was thrown, the message is a string: a value or Error message that is not text, or
        // cannot be turned into text, gives a generic one (adversary r32, r33).
        let message = 'unknown error'
        try {
          const text: unknown = error instanceof Error ? error.message : String(error)
          if (typeof text === 'string') {
            message = text
          }
        } catch {
          // keeps the generic message
        }
        record(`navigation failed: ${message}`)
        cannotOpenOnce(message)
        return
      }
      pending.delete(compactKey(key))
      remember(key)
      record('opened event card')
    }

    // A delivery from expo-notifications: read once, then shown as "Event not found" or opened.
    const handle = (response: Notifications.NotificationResponse) => {
      const notFound = () => Alert.alert('Event not found', 'This notification does not point to a valid event.')
      let read: Notifications.NotificationResponse | undefined // the one copy of the response (below)
      let tap: ReturnType<typeof readTap>
      const partial: { identifier?: string; date?: number } = {}
      try {
        // One plain copy, read once; everything below uses only the copy.
        read = snapshot(response, partial) as Notifications.NotificationResponse
        tap = readTap(read)
      } catch {
        // An unreadable response with a string identifier read before the failure can be told apart
        // from other bad taps: it shows "Event not found" once (adversary r38), under the same key a
        // readable bad observation of that notification uses (Codex day1 r10 F1).
        if (partial.identifier !== undefined) {
          const unreadableKey = identityKey('error-unreadable', partial.identifier, partial.date)
          const seenReadable = identityKey('error-id', partial.identifier, partial.date)
          if (wasHandled(unreadableKey) === true || wasHandled(seenReadable) === true) {
            return
          }
          remember(unreadableKey, true)
        }
        setLastTap({
          ...(read === undefined ? { action: null, contentKeys: null, remoteKeys: null } : safeDescribe(read)),
          at: new Date().toISOString(),
          eventId: null,
          eventIdUnknown: true,
          result: 'unreadable response',
          source: 'unknown',
        })
        notFound()
        return
      }
      const { eventId, key, source } = tap
      // A place that could hold an eventId was unreadable: the event id is unknown, even when another
      // place held one (the unreadable place could have disagreed), and so is where it came from.
      const shown = showTap({
        ...tap.described,
        eventId: eventId ?? null, // showTap quotes and shortens it
        eventIdInvalid: tap.eventIdInvalid,
        eventIdUnknown: !tap.containersOk,
        source: tap.containersOk ? source : 'unknown',
      })
      // One key per delivered notification. The identifier alone is not unique (Android uses a
      // push's `tag`, or a message id that can be null), so the key adds the send time, the event id
      // and the pushId our backend puts in every push. A hand-sent push has no pushId, so two of them
      // with the same identifier, time and event would share a key. The same delivery seen twice
      // (getLastNotificationResponse and the listener, or Android replaying the launch intent in a
      // new process) matches and acts once. Our pushes keep autoDismiss's default (true), so a tapped
      // notification leaves the shade; one kept with autoDismiss false would open only on its first
      // tap. A tap is recorded only once it was handled, so a failed navigation can be retried.
      if (tap.wellFormed && tap.pushOk && isValidEventId(eventId)) {
        // A tap that opens a card is always deduped (Expo gives every real response an identifier and
        // a date; one with neither is keyed by its eventId and pushId alone, a stated limit).
        // A real copy of the id: in V8 a short string sliced from a long one keeps the long one alive
        // (adversary r34). The key (built by JSON.stringify, then compacted) and shown are already copies.
        open({ eventId: JSON.parse(JSON.stringify(eventId)) as string, key: compactKey(key), shown }, false)
        return
      }
      // One that only shows "Event not found" is deduped only when it can be told apart from other bad
      // taps: a well-formed one by its identifier or date, a malformed one by its string identifier
      // (adversary r37; a wrong-typed identifier says nothing, so two such taps are not merged by date).
      // Otherwise every bad tap would share one key and only the first would ever show the error.
      // A bad tap an older build saved a key for (it showed its error, or opened it under looser rules) is
      // not shown again after an upgrade, whatever the branch below decides (adversary r49c).
      if (wasHandled(tap.legacyKey) === true) {
        return
      }
      if (tap.wellFormed ? tap.identified : tap.hasIdentifier) {
        // Its own key prefix: an error shown for a delivery never counts as that delivery opened, so a
        // later observation of it that would open still opens (Codex day1 r9 F1). With a string identifier
        // it is also matched against, and marks, the notification's identity for the unreadable branch
        // (Codex day1 r10 F1).
        const errorKey = JSON.stringify(['error', key])
        const id = tap.identity
        // Also its plain key: an older build saved a bad tap it showed "Event not found" for under that key
        // in the frozen record (adversary r48c); a delivery already opened needs no error either.
        if (
          wasHandled(errorKey) === true ||
          wasHandled(key) === true ||
          (id !== undefined && wasHandled(identityKey('error-unreadable', id.identifier, id.date)) === true)
        ) {
          return
        }
        remember(errorKey, true)
        if (id !== undefined) {
          remember(identityKey('error-id', id.identifier, id.date), true)
        }
      }
      setShownTap(
        shown,
        new Date().toISOString(),
        !tap.wellFormed ? 'malformed response' : tap.pushOk ? 'invalid event id' : 'invalid push id',
      )
      notFound()
    }
    // A failing expo-notifications call never crashes the layout (adversary r36): without a listener,
    // taps while the app runs cannot be seen, but the launch tap and Try again still work.
    let sub: { remove: () => void } | undefined
    try {
      sub = Notifications.addNotificationResponseReceivedListener(handle)
    } catch (error) {
      console.warn('Could not listen for notification taps', error)
    }
    live.push(open)
    let last: Notifications.NotificationResponse | null | undefined
    try {
      last = Notifications.getLastNotificationResponse()
    } catch (error) {
      console.warn('Could not read the notification that launched the app', error)
    }
    // null or undefined means no tap launched the app; any other value is handled (and shown as malformed).
    if (last != null) {
      handle(last)
    }
    return () => {
      const at = live.indexOf(open)
      if (at >= 0) {
        live.splice(at, 1)
      }
      try {
        sub?.remove()
      } catch (error) {
        console.warn('Could not stop listening for notification taps', error)
      }
    }
  }, [ready, router])
}
