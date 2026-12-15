import type { Lamports } from '@solana/kit'
import { Account } from '@wallet-ui/react-native-kit'
import { Pressable, View } from 'react-native'

import { T } from '@/features/brief/ui/brief-ui'
import { Icon } from '@/features/brief/ui/icons'
import { useGetBalance } from '@/features/wallet/data-access/use-get-balance'
import { formatError } from './util/format-error'

export const LAMPORTS_PER_SOL = 1_000_000_000n
function formatLamports(lamports: Lamports) {
  const fractional = lamports % LAMPORTS_PER_SOL
  const whole = lamports / LAMPORTS_PER_SOL

  if (fractional === 0n) {
    return `${whole.toLocaleString()} SOL`
  }

  const fractionalDisplay = fractional.toString().padStart(9, '0').replace(/0+$/, '')
  return `${whole.toLocaleString()}.${fractionalDisplay} SOL`
}

export function WalletFeatureBalance({ account }: { account: Account }) {
  const balance = useGetBalance(account.address)
  const value = balance.data?.value
  const balanceText = value !== undefined ? formatLamports(value) : balance.isError ? 'Unable to load' : 'Loading...'
  // A failed refetch keeps the last value, so say so rather than passing it off as current.
  const isStale = value !== undefined && balance.isError

  return (
    <View style={{ gap: 8 }}>
      <T color="rgba(255,255,255,0.85)" size={14}>
        Balance
      </T>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <T color="#FFFFFF" f="big" lh={42} size={36} style={{ flexShrink: 1 }}>
          {balanceText}
        </T>
        <Pressable
          accessibilityLabel="Refresh balance"
          accessibilityRole="button"
          disabled={balance.isFetching}
          hitSlop={10}
          onPress={() => void balance.refetch()}
          style={{ opacity: balance.isFetching ? 0.5 : 1 }}
        >
          <Icon color="#FFFFFF" name="refresh" size={20} />
        </Pressable>
      </View>
      {isStale ? (
        <T color="rgba(255,255,255,0.85)" size={13}>
          Last known value; refresh failed
        </T>
      ) : null}
      {balance.isError ? (
        <T accessibilityRole="alert" color="#FFFFFF" lh={19} size={13}>
          {formatError(balance.error)}
        </T>
      ) : null}
    </View>
  )
}
