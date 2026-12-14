import { getExplorerUrl, useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'

import { assertDevnetGenesis } from '@/features/brief/devnet'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import {
  buildMaintainerMemo,
  isValidEventId,
  MAINTAINER_STATUSES,
  type MaintainerStatus,
} from '@/features/brief/memo/solbrief-memo'
import { ToolsUiStatusAlert } from '@/features/tools/ui/tools-ui-status-alert'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { executeWalletSignAndSendTransaction } from '@/features/wallet/util/execute-wallet-sign-and-send-transaction'
import { formatError } from '@/features/wallet/util/format-error'

type SignState =
  | { kind: 'idle' }
  | { kind: 'signing'; status: MaintainerStatus }
  | { kind: 'sent'; signature: string; status: MaintainerStatus }
  | { kind: 'failed'; message: string }

// Team response (the required Solana feature): the team behind a token signs a short status for this
// event into a devnet SPL Memo through Mobile Wallet Adapter. Shown on the event page under the evidence.
export function BriefTeamResponse({ eventId, team }: { eventId: string | undefined; team?: string }) {
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const [sign, setSign] = useState<SignState>({ kind: 'idle' })
  // The last note signed on this page: kept when a later attempt is pending or fails (adversary sc3).
  const [signed, setSigned] = useState<{ signature: string; status: MaintainerStatus } | null>(null)

  if (!isValidEventId(eventId)) {
    return (
      <ToolsUiStatusAlert
        description="This link does not name a valid event."
        status="danger"
        title="Event not found"
      />
    )
  }

  const isDevnet = cluster.id === 'solana:devnet'

  function openExplorer(signature: string) {
    const showError = (error: unknown) => Alert.alert('Could not open the explorer', formatError(error))
    try {
      Linking.openURL(
        getExplorerUrl({ network: { id: cluster.id, url: cluster.url }, path: `/tx/${signature}`, provider: 'solana' }),
      ).catch(showError)
    } catch (error) {
      showError(error)
    }
  }

  async function signUpdate(status: MaintainerStatus) {
    if (!wallet.account || !eventId) {
      return
    }
    setSign({ kind: 'signing', status })
    try {
      assertDevnetGenesis(await client.rpc.getGenesisHash().send())
      const signature = await executeWalletSignAndSendTransaction({
        account: wallet.account,
        client,
        getTransactionSigner: wallet.getTransactionSigner,
        text: buildMaintainerMemo(eventId, status),
      })
      setSign({ kind: 'sent', signature, status })
      setSigned({ signature, status })
    } catch (error) {
      setSign({ kind: 'failed', message: formatError(error) })
    }
  }

  const who = team ? `the ${team} team` : 'the team'
  return (
    <Card className="gap-4 p-5">
      <View className="gap-1">
        <Card.Title className="text-xl font-bold">Team response</Card.Title>
        <Card.Description className="leading-relaxed">
          {signed
            ? // Codex screens r2 F1: any wallet can sign, so the note is the user's own demo note, never a team's word.
              `You signed: ${MAINTAINER_STATUSES[signed.status]}. Signed with your own wallet on Solana devnet as a demo, not as proof you are ${who}.`
            : `A team can sign a short note about this event on Solana devnet, so you can tell whether it was planned. This build does not read posted notes back yet.`}
        </Card.Description>
        <Text className="pt-2 text-sm font-bold text-muted">{`DEMO: try it as ${who}. Your wallet signs a short note on Solana devnet, linked to this event. No tokens are transferred; your wallet pays the devnet network fee.`}</Text>
      </View>

      {!isDevnet ? (
        <ToolsUiStatusAlert
          description="Switch the cluster to Devnet in Settings before signing."
          status="danger"
          title="Not on devnet"
        />
      ) : !wallet.account ? (
        <WalletUiConnectButton connect={wallet.connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
      ) : (
        (Object.keys(MAINTAINER_STATUSES) as MaintainerStatus[]).map((status) => (
          <Button
            isDisabled={sign.kind === 'signing'}
            key={status}
            onPress={() => void signUpdate(status)}
            variant="outline"
          >
            {sign.kind === 'signing' && sign.status === status ? 'Waiting for wallet...' : MAINTAINER_STATUSES[status]}
          </Button>
        ))
      )}

      {signed ? (
        <Pressable
          accessibilityHint="Opens this transaction in Solana Explorer."
          accessibilityRole="link"
          onPress={() => openExplorer(signed.signature)}
        >
          <ToolsUiStatusAlert
            description={`${MAINTAINER_STATUSES[signed.status]}. Memo tx ${ellipsify(signed.signature)} (tap to open)`}
            status="success"
            title="Update signed"
          />
        </Pressable>
      ) : null}
      {sign.kind === 'failed' ? (
        <ToolsUiStatusAlert description={sign.message} status="danger" title="Signing failed" />
      ) : null}
    </Card>
  )
}
