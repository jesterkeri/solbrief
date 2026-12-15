import { getExplorerUrl, useMobileWallet } from '@wallet-ui/react-native-kit'
import type { Account } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { Pressable, View } from 'react-native'

import { Body, Box, Section, T, usePalette } from '@/features/brief/ui/brief-ui'
import { Icon } from '@/features/brief/ui/icons'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { useGetTransactionSignatures } from '@/features/wallet/data-access/use-get-transaction-signatures'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { WalletUiStatusAlert } from '@/features/wallet/ui/wallet-ui-status-alert'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

type WalletActivityGroup = {
  dateKey: string
  title: string
  transactions: WalletActivityTransaction[]
}

type WalletActivityTransaction = NonNullable<ReturnType<typeof useGetTransactionSignatures>['data']>[number]

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
})

function formatDate(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'Unknown date'
  }

  return dateFormatter.format(new Date(Number(blockTime) * 1000))
}

function formatTime(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'Time unavailable'
  }

  return timeFormatter.format(new Date(Number(blockTime) * 1000))
}

function getDateKey(blockTime: WalletActivityTransaction['blockTime']) {
  if (blockTime === null) {
    return 'unknown'
  }

  return new Date(Number(blockTime) * 1000).toISOString().slice(0, 10)
}

function groupTransactionsByDate(transactions: readonly WalletActivityTransaction[]) {
  return transactions.reduce<WalletActivityGroup[]>((groups, transaction) => {
    const dateKey = getDateKey(transaction.blockTime)
    const lastGroup = groups[groups.length - 1]

    if (lastGroup?.dateKey === dateKey) {
      lastGroup.transactions.push(transaction)
      return groups
    }

    groups.push({
      dateKey,
      title: formatDate(transaction.blockTime),
      transactions: [transaction],
    })
    return groups
  }, [])
}

function getTransactionStatus(transaction: WalletActivityTransaction): string {
  if (transaction.err) {
    return 'Failed'
  }

  if (transaction.confirmationStatus === 'finalized') {
    return 'Success'
  }

  return transaction.confirmationStatus === 'confirmed' ? 'Confirmed' : 'Pending'
}

export function WalletFeatureActivity() {
  const wallet = useMobileWallet()
  const { account, connect } = wallet

  return (
    <ShellUiPage>
      {account ? (
        <WalletFeatureActivityList account={account} />
      ) : (
        <WalletUiConnectButton connect={connect}>Connect wallet</WalletUiConnectButton>
      )}
    </ShellUiPage>
  )
}

function WalletFeatureActivityList({ account }: { account: Account }) {
  const c = usePalette()
  const { cluster } = useAppCluster()
  const activity = useGetTransactionSignatures(account.address)
  const transactions = activity.data
  const groups = groupTransactionsByDate(transactions ?? [])
  // A failed refetch keeps the last list, so say so rather than passing it off as current.
  const isStale = transactions !== undefined && activity.isError

  return (
    <View style={{ gap: 22 }}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <Body style={{ flex: 1 }}>Latest confirmed transactions on {cluster.label}.</Body>
        <Pressable
          accessibilityLabel="Refresh activity"
          accessibilityRole="button"
          disabled={activity.isFetching}
          hitSlop={10}
          onPress={() => void activity.refetch()}
          style={{ opacity: activity.isFetching ? 0.5 : 1 }}
        >
          <Icon color={c.primary} name="refresh" size={22} />
        </Pressable>
      </View>
      {activity.isError ? (
        <WalletUiStatusAlert description={formatError(activity.error)} status="danger" title="Activity error" />
      ) : null}

      {activity.isLoading ? (
        <Body>Loading activity...</Body>
      ) : transactions === undefined ? (
        // Without this branch a failed read falls through to the empty state and claims there is
        // no activity, which is indistinguishable from a genuinely empty history.
        <Body>Unable to load activity.</Body>
      ) : groups.length ? (
        <>
          {isStale ? <Body muted>Last known activity; refresh failed</Body> : null}
          {groups.map((group) => (
            <Section key={group.dateKey} title={group.title}>
              <Box style={{ gap: 0, paddingVertical: 2 }}>
                {group.transactions.map((transaction, n) => {
                  const explorerUrl = getExplorerUrl({
                    network: {
                      id: cluster.id,
                      url: cluster.url,
                    },
                    path: `/tx/${transaction.signature}`,
                    provider: 'solana',
                  })
                  const when = `${formatTime(transaction.blockTime)}, slot ${transaction.slot.toLocaleString()}`
                  return (
                    <Pressable
                      accessibilityHint="Opens this transaction in Solana Explorer."
                      accessibilityLabel={`Open transaction ${transaction.signature}, ${getTransactionStatus(transaction)}, ${when}`}
                      accessibilityRole="link"
                      key={transaction.signature}
                      onPress={() => void Linking.openURL(explorerUrl)}
                      style={{
                        alignItems: 'center',
                        borderTopColor: c.line,
                        borderTopWidth: n ? 1 : 0,
                        flexDirection: 'row',
                        gap: 12,
                        paddingVertical: 14,
                      }}
                    >
                      <View style={{ flex: 1, gap: 3 }}>
                        <T color={c.primary} f="bold" size={15} style={{ textDecorationLine: 'underline' }}>
                          {ellipsify(transaction.signature)}
                        </T>
                        <T color={c.ink3} size={13}>
                          {when}
                        </T>
                      </View>
                      <T color={transaction.err ? c.bad : c.ink2} f="semi" size={14}>
                        {getTransactionStatus(transaction)}
                      </T>
                    </Pressable>
                  )
                })}
              </Box>
            </Section>
          ))}
        </>
      ) : (
        <Body>No recent activity found.</Body>
      )}
    </View>
  )
}
