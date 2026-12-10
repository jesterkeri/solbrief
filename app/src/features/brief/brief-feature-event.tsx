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
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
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

// Day 1 version of the event card: proves the deep link lands on the right event id and that a
// maintainer update can be signed on devnet through Mobile Wallet Adapter. Event evidence from the
// backend is added once the events API exists.
export function BriefFeatureEvent({ eventId }: { eventId: string | undefined }) {
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const [sign, setSign] = useState<SignState>({ kind: 'idle' })

  if (!isValidEventId(eventId)) {
    return (
      <ShellUiPage>
        <ToolsUiStatusAlert
          description="This link does not name a valid event."
          status="danger"
          title="Event not found"
        />
      </ShellUiPage>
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
    } catch (error) {
      setSign({ kind: 'failed', message: formatError(error) })
    }
  }

  return (
    <ShellUiPage>
      <Card className="gap-2 p-5">
        <Card.Title className="text-xl font-bold">Event</Card.Title>
        <Text className="font-mono text-base text-neutral-700 dark:text-neutral-300">{eventId}</Text>
      </Card>

      <Card className="gap-4 p-5">
        <View className="gap-1">
          <Card.Title className="text-xl font-bold">What the maintainer said</Card.Title>
          <Card.Description className="leading-relaxed">
            Sign a short status for this event. It is written to a devnet memo with your wallet.
          </Card.Description>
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
              {sign.kind === 'signing' && sign.status === status
                ? 'Waiting for wallet...'
                : MAINTAINER_STATUSES[status]}
            </Button>
          ))
        )}

        {sign.kind === 'sent' ? (
          <Pressable
            accessibilityHint="Opens this transaction in Solana Explorer."
            accessibilityRole="link"
            onPress={() => openExplorer(sign.signature)}
          >
            <ToolsUiStatusAlert
              description={`${MAINTAINER_STATUSES[sign.status]}. Memo tx ${ellipsify(sign.signature)} (tap to open)`}
              status="success"
              title="Update signed"
            />
          </Pressable>
        ) : null}
        {sign.kind === 'failed' ? (
          <ToolsUiStatusAlert description={sign.message} status="danger" title="Signing failed" />
        ) : null}
      </Card>
    </ShellUiPage>
  )
}
