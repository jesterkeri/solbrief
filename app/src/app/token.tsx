import { useIsFocused, useLocalSearchParams } from 'expo-router'

import { TokenFeatureCheck } from '@/features/token/token-feature-check'

export default function TokenScreen() {
  const { address } = useLocalSearchParams<{ address?: string }>()
  const focused = useIsFocused()
  const start = typeof address === 'string' && address.trim() ? address.trim() : undefined
  // The tab navigator keeps this screen mounted, and opening it again with the same address (or none) does not change
  // its params, so the checker is drawn only while the screen is in front: every visit starts on the address it was
  // opened with, or empty, never on a token searched on an earlier visit (adversary trending r1c). Keyed by that
  // address too, for an address that changes while it is in front.
  return focused ? <TokenFeatureCheck key={start ?? 'none'} start={start} /> : null
}
