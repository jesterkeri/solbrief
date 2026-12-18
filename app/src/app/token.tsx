import { useLocalSearchParams } from 'expo-router'

import { TokenFeatureCheck } from '@/features/token/token-feature-check'

export default function TokenScreen() {
  const { address } = useLocalSearchParams<{ address?: string }>()
  const start = typeof address === 'string' && address.trim() ? address.trim() : undefined
  // Keyed by the address it opens with: the tab navigator reuses this screen.
  return <TokenFeatureCheck key={start ?? 'none'} start={start} />
}
