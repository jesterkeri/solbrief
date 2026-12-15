import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { TextInput } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { AppClusterSwitcher } from '@/features/core/ui/app-cluster-switcher'
import { Body, FONT, MainButton, Section, usePalette } from '@/features/brief/ui/brief-ui'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function SettingsFeatureCluster() {
  const { cluster, clusters, resetClusters, updateClusterUrl } = useAppCluster()
  const c = usePalette()
  const [selectedClusterId, setSelectedClusterId] = useState<SolanaClusterId>(cluster.id)
  const selectedCluster = clusters.find((item) => item.id === selectedClusterId) ?? clusters[0]
  const [draftUrls, setDraftUrls] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<string | null>(null)
  const url = selectedCluster ? (draftUrls[selectedCluster.id] ?? selectedCluster.url) : ''

  return (
    <ShellUiPage>
      <Section title="Cluster">
        <Body>RPC and wallet authorization target.</Body>
        <AppClusterSwitcher
          onSelectCluster={(clusterId) => {
            setSelectedClusterId(clusterId)
            setStatus(null)
          }}
          selectedClusterId={selectedClusterId}
        />
      </Section>
      {selectedCluster ? (
        <Section title={`${selectedCluster.label} URL`}>
          <Body>Leave the URL empty to keep this cluster visible but disabled.</Body>
          <TextInput
            accessibilityLabel={`${selectedCluster.label} URL`}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onChangeText={(value) => {
              setDraftUrls((current) => ({
                ...current,
                [selectedCluster.id]: value,
              }))
            }}
            placeholder="RPC URL"
            placeholderTextColor={c.ink3}
            style={{
              borderColor: c.outline,
              borderRadius: 14,
              borderWidth: 1,
              color: c.ink,
              fontFamily: FONT.body,
              fontSize: 15,
              minHeight: 56,
              paddingHorizontal: 18,
            }}
            value={url}
          />
          {status ? <Body>{status}</Body> : null}
          <MainButton
            label="Update URL"
            onPress={() => {
              try {
                updateClusterUrl(selectedCluster.id, url)
                setDraftUrls((current) => {
                  const next = { ...current }
                  delete next[selectedCluster.id]
                  return next
                })
                setStatus(`${selectedCluster.label} URL updated.`)
              } catch (error) {
                setStatus(error instanceof Error ? error.message : 'Unable to update cluster URL.')
              }
            }}
          />
          <MainButton
            kind="quiet"
            label="Reset to Default"
            onPress={() => {
              resetClusters()
              setDraftUrls({})
              setStatus('Cluster settings reset to default.')
            }}
          />
        </Section>
      ) : null}
    </ShellUiPage>
  )
}
