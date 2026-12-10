import { useLocalSearchParams } from 'expo-router'

import { BriefFeatureEvent } from '@/features/brief/brief-feature-event'

export default function EventScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>()
  return <BriefFeatureEvent eventId={typeof id === 'string' ? id : undefined} />
}
