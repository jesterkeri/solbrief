import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { fetchEvent, useBrief } from './brief-api'
import type { Brief, BriefEvent, BriefItem } from './brief-types'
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

  // Discover reads stored events on its own, so it can hold a newer read of this event than the brief, such as a
  // release whose npm date came in since (Codex discover r4, 1). The newer read of the event wins; the reasons stay
  // the brief's.
  if (found && found.brief === live.data && id) {
    const lists = qc.getQueryState<DiscoverLists>(['discover', 'lists'])
    const L = lists?.data
    const newer: BriefEvent | undefined = L
      ? [...(L.opportunities ?? []), ...(L.jobs ?? []), ...(L.sdk ?? [])].find((e) => e.id === id)
      : undefined
    if (newer && lists!.dataUpdatedAt > live.dataUpdatedAt) found = { ...found, item: { ...found.item, event: newer } }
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

  if (!id) return { loading: false }
  if (found) return { ...found, briefState: 'has it', loading: false }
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
  const item = stored.data?.items[0]
  if (stored.data && item) return { brief: stored.data, briefState, item, loading: false, retry }
  // Not stored, or that could not be read: the brief can still have it while it is loading, unless the read failed.
  const error = stored.error ?? (briefState === 'failed' ? live.error : null) ?? undefined
  return { error, loading: stored.isFetching || (!error && briefState === 'loading'), retry }
}
