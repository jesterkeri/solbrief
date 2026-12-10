import { useLocalSearchParams } from 'expo-router'

import { BriefFeatureEvent } from '@/features/brief/brief-feature-event'

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  const eventId = typeof id === 'string' ? id : undefined
  // Keyed by event id: the tab navigator reuses this screen, so a new event must start from fresh state.
  return <BriefFeatureEvent eventId={eventId} key={eventId ?? 'none'} />
}
