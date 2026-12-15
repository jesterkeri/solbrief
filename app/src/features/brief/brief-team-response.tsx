import { getExplorerUrl, useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'

import { assertDevnetGenesis } from '@/features/brief/devnet'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import {
  buildMaintainerMemo,
  isValidEventId,
  MAINTAINER_STATUSES,
  type MaintainerStatus,
} from '@/features/brief/memo/solbrief-memo'
import { Body, Box, Section, T, usePalette } from '@/features/brief/ui/brief-ui'
import { ToolsUiStatusAlert } from '@/features/tools/ui/tools-ui-status-alert'
import { oneWalletRequest, useWalletRequest } from '@/features/wallet/data-access/wallet-request'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { executeWalletSignAndSendTransaction } from '@/features/wallet/util/execute-wallet-sign-and-send-transaction'
import { formatError } from '@/features/wallet/util/format-error'

type SignState =
  { kind: 'idle' } | { kind: 'sent'; signature: string; status: MaintainerStatus } | { kind: 'failed'; message: string }

// Team response (the required Solana feature): the team behind a token signs a short status for this
// event into a devnet SPL Memo through Mobile Wallet Adapter. Shown on the event page under the evidence.
export function BriefTeamResponse({ eventId, team }: { eventId: string | undefined; team?: string }) {
  const c = usePalette()
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const [sign, setSign] = useState<SignState>({ kind: 'idle' })
  // Any open request keeps these buttons off, also one started on another event's page.
  const request = useWalletRequest()
  const signing = request?.kind === 'sign' && request.eventId === eventId ? request.status : undefined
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

  const signUpdate = (status: MaintainerStatus) =>
    oneWalletRequest({ eventId, kind: 'sign', status }, () => askWallet(status))

  async function askWallet(status: MaintainerStatus) {
    if (!wallet.account || !eventId) {
      return
    }
    setSign({ kind: 'idle' })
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
    <Section title="Team response">
      <Box>
        <Body>
          {signed
            ? // Codex screens r2 F1: any wallet can sign, so the note is the user's own demo note, never a team's word.
              `You signed: ${MAINTAINER_STATUSES[signed.status]}. Signed with your own wallet on Solana devnet as a demo, not as proof you are ${who}.`
            : `Sign a short note about this event from your wallet on Solana devnet. This build does not check who signed a note and does not read notes back yet.`}
        </Body>
        <T
          color={c.ink3}
          lh={19}
          size={13}
        >{`DEMO: try it as ${who}. Your wallet signs a short note on Solana devnet, linked to this event. No tokens are transferred; your wallet pays the devnet network fee.`}</T>

        {!isDevnet ? (
          <ToolsUiStatusAlert
            description="Switch the cluster to Devnet in Settings before signing."
            status="danger"
            title="Not on devnet"
          />
        ) : !wallet.account ? (
          <WalletUiConnectButton connect={wallet.connect}>Connect wallet</WalletUiConnectButton>
        ) : (
          <View style={{ gap: 10 }}>
            {(Object.keys(MAINTAINER_STATUSES) as MaintainerStatus[]).map((status) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy: signing === status, disabled: !!request }}
                disabled={!!request}
                key={status}
                onPress={() => void signUpdate(status)}
                style={({ pressed }) => ({
                  alignItems: 'center',
                  backgroundColor: c.chip,
                  borderColor: c.outline,
                  borderRadius: 999,
                  borderWidth: 1,
                  justifyContent: 'center',
                  minHeight: 50,
                  opacity: request ? 0.5 : pressed ? 0.8 : 1,
                  paddingHorizontal: 18,
                })}
              >
                <T f="button" size={15}>
                  {signing === status ? 'Waiting for wallet...' : MAINTAINER_STATUSES[status]}
                </T>
              </Pressable>
            ))}
            {request && !signing ? <Body muted>Your wallet is still busy with an earlier request.</Body> : null}
          </View>
        )}

        {signed ? (
          <Pressable
            accessibilityHint="Opens this transaction in Solana Explorer."
            accessibilityRole="link"
            onPress={() => openExplorer(signed.signature)}
          >
            <ToolsUiStatusAlert
              description={`${MAINTAINER_STATUSES[signed.status]}. Memo tx ${ellipsify(signed.signature)} (tap to open)`}
              inLink
              status="success"
              title="Update signed"
            />
          </Pressable>
        ) : null}
        {sign.kind === 'failed' ? (
          <ToolsUiStatusAlert description={sign.message} status="danger" title="Signing failed" />
        ) : null}
      </Box>
    </Section>
  )
}
