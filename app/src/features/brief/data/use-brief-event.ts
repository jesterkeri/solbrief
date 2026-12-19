import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { fetchEvent, useBrief } from './brief-api'
import type { Brief, BriefEvent, BriefItem } from './brief-types'
import { recountReasons } from './describe-event'
import type { DiscoverLists } from './discover-api'
import { briefQuery } from './profile'
import { useProfile, useReplay } from './profile-store'

// The event page reads the event, and why it matters, only from the brief of the current answers (or the Demo replay
// that is running): a brief loaded for earlier answers would give reasons that are no longer true (Codex alerts r3 F4).
// An alert can name an event newer than that brief, so when it lacks one it is fetched once more. An event it does not
// have is read by itself at the same time, so a slow brief holds nothing up (r3 F5); then there are no reasons, and
// `briefState` says whether that is because the brief is still loading, could not be loaded, or no longer has it.
export type BriefState = 'failed' | 'has it' | 'left' | 'loading'
export function useBriefEvent(id: string | undefined): {
  item?: BriefItem
  brief?: Brief
  // The server time of the read the item's event comes from.
  at?: string
  briefState?: BriefState
  loading: boolean
  error?: Error
  retry?: () => void
} {
  const qc = useQueryClient()
  const profile = useProfile()
  const replay = useReplay()
  const sample = useBrief(replay ? replay.query : '', true, !!id && !!replay)
  const hit = (b: Brief | undefined) => b?.items.find((i) => i.event.id === id)
  // A replay event never needs the live brief.
  const replayFirst = !!replay && (sample.isPending || !!hit(sample.data))
  const live = useBrief(briefQuery(profile), false, !!id && !replayFirst)
  const [asked, setAsked] = useState<string>()

  let found: { brief: Brief; item: BriefItem } | undefined
  // A sample's page can stay open after its replay was left: the server has no such event, so it keeps its brief.
  const samples = id ? qc.getQueriesData<Brief>({ queryKey: ['brief', 'replay'] }).map(([, data]) => data) : []
  for (const b of [replay ? sample.data : live.data, live.data, ...samples]) {
    const item = hit(b)
    if (b && item) {
      found = { brief: b, item }
      break
    }
  }

  // Discover reads stored events on its own, so it can hold a newer read of this event than the brief or than the
  // event's own read, such as a release whose npm date came in since (Codex discover r4, 1), and it holds events the
  // brief does not. Of the live brief's, the event's own and Discover's reads of it, the newest gives the event: by
  // the server's clock first, then by when the phone got it, Discover winning a tie. The reasons stay the brief's
  // (adversary discover r18), and `at` is that read's time, so the page counts a deadline from it (Codex discover
  // r5, 2). The event's own read is weighed even when the brief has the event (Codex discover r5, 3).
  const lists = id ? qc.getQueryState<DiscoverLists>(['discover', 'lists']) : undefined
  const L = lists?.data
  // A list kept from an earlier read after a failed refresh keeps that read's time (asOf), so the row is as old as
  // its own list, not as the answer around it (adversary discover r19).
  let disc: BriefEvent | undefined
  let discAt: string | undefined
  for (const k of ['opportunities', 'jobs', 'sdk'] as const) {
    const e = L?.[k]?.find((x) => x.id === id)
    if (e && L) {
      disc = e
      discAt = L.asOf[k] ?? L.now
      break
    }
  }
  type Read = { event: BriefEvent; at: string; got: number }
  const newer = (a: Read, b: Read) => {
    const x = Date.parse(a.at)
    const y = Date.parse(b.at)
    if (x !== y && Number.isFinite(x) && Number.isFinite(y)) return x > y
    return a.got >= b.got
  }
  const newest = (reads: (Read | undefined)[]) =>
    reads.reduce<Read | undefined>((best, r) => (r && (!best || newer(r, best)) ? r : best), undefined)
  // The newer event in place of the old one, in the brief too, so the page finds it there (what waited after it).
  // Its deadline reason is counted again from the newer read, so it says what the countdown says (Codex discover r6, 1).
  const withEvent = (b: Brief, item: BriefItem, pick: Read): { brief: Brief; item: BriefItem } => {
    if (pick.event === item.event && pick.at === b.now) return { brief: b, item }
    const next = {
      ...item,
      event: pick.event,
      reasons: recountReasons(item.reasons, pick.event.deadline, new Date(pick.at)),
    }
    return { brief: { ...b, items: b.items.map((i) => (i === item ? next : i)) }, item: next }
  }

  // Fetched, and the event is not in it: ask once per id for a newer one.
  const missing = !!id && !found && live.isSuccess && !live.isFetching
  const { refetch } = live
  useEffect(() => {
    if (!missing || asked === id) return
    // Marked when the answer is in, with no cleanup: the fetch itself makes `missing` false, so a cleanup
    // would drop the mark and the page would ask again forever.
    void refetch().finally(() => setAsked(id))
  }, [asked, id, missing, refetch])

  const stored = useQuery({
    enabled: !!id && !found && !replayFirst,
    queryFn: () => fetchEvent(id!),
    queryKey: ['event', id],
  })
  // A read already kept is data even while the query is off.
  const own = stored.data?.items[0]
  const ownRead: Read | undefined =
    stored.data && own ? { at: stored.data.now, event: own.event, got: stored.dataUpdatedAt } : undefined
  const discRead: Read | undefined =
    disc && discAt && lists ? { at: discAt, event: disc, got: lists.dataUpdatedAt } : undefined

  if (!id) return { loading: false }
  if (found) {
    // A replay's brief is its own world: nothing else is newer than it.
    if (found.brief !== live.data) return { ...found, at: found.brief.now, briefState: 'has it', loading: false }
    const pick = newest([{ at: found.brief.now, event: found.item.event, got: live.dataUpdatedAt }, ownRead, discRead])!
    return { ...withEvent(found.brief, found.item, pick), at: pick.at, briefState: 'has it', loading: false }
  }
  const retry = () => {
    void refetch()
    void stored.refetch()
  }
  const briefState: BriefState = live.isFetching
    ? 'loading'
    : live.isError
      ? 'failed'
      : asked === id
        ? 'left'
        : 'loading'
  if (stored.data && own) {
    const pick = newest([ownRead, discRead])!
    return { ...withEvent(stored.data, own, pick), at: pick.at, briefState, loading: false, retry }
  }
  // The event's own read is not in (or failed), but Discover has just shown it: its read is the page.
  if (discRead) {
    const only: BriefItem = { event: discRead.event, push: false, reasons: [] }
    return {
      at: discRead.at,
      brief: { items: [only], now: discRead.at, push: null, sample: false },
      briefState,
      item: only,
      loading: false,
      retry,
    }
  }
  // Not stored, or that could not be read: the brief can still have it while it is loading, unless the read failed.
  const error = stored.error ?? (briefState === 'failed' ? live.error : null) ?? undefined
  return { error, loading: stored.isFetching || (!error && briefState === 'loading'), retry }
}
