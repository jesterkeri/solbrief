import { useQueryClient } from '@tanstack/react-query'

import { useBrief } from './brief-api'
import type { Brief, BriefItem } from './brief-types'
import { briefQuery } from './profile'
import { useProfile, useReplay } from './profile-store'

// The event page reads the event from a brief already loaded (live or replay). A notification tap on a
// cold start has none loaded, so the current brief is fetched and searched too.
export function useBriefEvent(id: string | undefined): {
  item?: BriefItem
  brief?: Brief
  loading: boolean
  error?: Error
} {
  const qc = useQueryClient()
  const profile = useProfile()
  const replay = useReplay()
  const current = useBrief(replay ? replay.query : briefQuery(profile), !!replay, !!id)
  if (!id) return { loading: false }
  const hit = (b: Brief | undefined) => b?.items.find((i) => i.event.id === id)
  if (hit(current.data)) return { brief: current.data, item: hit(current.data), loading: false }
  for (const [, data] of qc.getQueriesData<Brief>({ queryKey: ['brief'] })) {
    if (hit(data)) return { brief: data, item: hit(data), loading: false }
  }
  return { error: current.error ?? undefined, loading: current.isPending }
}
