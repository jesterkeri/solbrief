import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { fetchEvent, useBrief } from './brief-api'
import type { Brief, BriefItem } from './brief-types'
import { briefQuery } from './profile'
import { useProfile, useReplay } from './profile-store'

// The event page reads the event from a brief already loaded (live or replay). An alert can name an event
// newer than every loaded brief (a cold start, an event page left open, Demo replay running), so when none
// has it the live brief is fetched once more for that id. If that has no such event either, the stored event itself
// is read (Codex alerts r2 F6), and only then does the page say it cannot be found.
export function useBriefEvent(id: string | undefined): {
  item?: BriefItem
  brief?: Brief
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
  const live = useBrief(briefQuery(profile), false, !!id && !(replay && (sample.isPending || hit(sample.data))))
  const [asked, setAsked] = useState<string>()

  let found: { brief: Brief; item: BriefItem } | undefined
  const loaded = id ? qc.getQueriesData<Brief>({ queryKey: ['brief'] }).map(([, data]) => data) : []
  for (const b of [replay ? sample.data : live.data, live.data, ...loaded]) {
    const item = hit(b)
    if (b && item) {
      found = { brief: b, item }
      break
    }
  }

  // Fetched, and the event is not in it: ask once per id for a newer one.
  const missing = !!id && !found && live.isFetched && !live.isFetching
  const { refetch } = live
  useEffect(() => {
    if (!missing || asked === id) return
    // Marked when the answer is in, with no cleanup: the fetch itself makes `missing` false, so a cleanup
    // would drop the mark and the page would ask again forever.
    void refetch().finally(() => setAsked(id))
  }, [asked, id, missing, refetch])

  const stored = useQuery({
    enabled: missing && asked === id,
    queryFn: () => fetchEvent(id!),
    queryKey: ['event', id],
  })

  if (!id) return { loading: false }
  if (found) return { ...found, loading: false }
  if (stored.data?.items[0]) return { brief: stored.data, item: stored.data.items[0], loading: false }
  return {
    error: stored.error ?? undefined,
    loading: live.isPending || live.isFetching || asked !== id || stored.isPending || stored.isFetching,
    retry: () => {
      void refetch()
      void stored.refetch()
    },
  }
}
