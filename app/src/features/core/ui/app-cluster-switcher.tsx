import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { Pressable, View } from 'react-native'

import { Chip, INK, LILAC, T, usePalette } from '@/features/brief/ui/brief-ui'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'

export function AppClusterSwitcher({
  onSelectCluster,
  selectedClusterId,
}: {
  onSelectCluster?: (clusterId: SolanaClusterId) => void
  selectedClusterId?: SolanaClusterId
}) {
  const c = usePalette()
  const { cluster: activeCluster, clusters, setCluster } = useAppCluster()
  const selectedId = selectedClusterId ?? activeCluster.id

  return (
    <View style={{ gap: 10 }}>
      {clusters.map((cluster) => {
        const isActive = activeCluster.id === cluster.id
        const isSelected = selectedId === cluster.id
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
            key={cluster.id}
            onPress={() => {
              onSelectCluster?.(cluster.id)

              if (cluster.isEnabled) {
                setCluster(cluster.id)
              }
            }}
            style={{
              alignItems: 'center',
              backgroundColor: isSelected ? LILAC : c.glass,
              borderColor: isSelected ? INK : c.line,
              borderRadius: 22,
              borderWidth: isSelected ? 2.5 : 1.5,
              flexDirection: 'row',
              gap: 12,
              padding: 14,
            }}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <T color={isSelected ? INK : c.ink} f="bold" size={16}>
                {cluster.label}
              </T>
              <T color={isSelected ? 'rgba(14,11,20,0.72)' : c.ink3} size={13}>
                {cluster.url || 'No RPC URL configured.'}
              </T>
            </View>
            <Chip
              label={isActive ? 'Active' : cluster.isEnabled ? 'Ready' : 'Disabled'}
              onCard={isSelected ? 'light' : undefined}
            />
          </Pressable>
        )
      })}
    </View>
  )
}
