import { SettingsFeatureCluster } from '@/features/settings/settings-feature-cluster'

// The same page as Settings > Cluster, inside the Wallet tab: a link across tabs would leave Settings stuck on it.
export default function WalletClusterScreen() {
  return <SettingsFeatureCluster />
}
