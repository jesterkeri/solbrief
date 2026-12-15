import { Account } from '@wallet-ui/react-native-kit'
import { useToast } from 'heroui-native/toast'
import { Pressable, View } from 'react-native'

import { gradient, LIME, Sticker, T } from '@/features/brief/ui/brief-ui'
import { Icon } from '@/features/brief/ui/icons'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { oneWalletRequest, useWalletRequest } from '@/features/wallet/data-access/wallet-request'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { WalletFeatureBalance } from '@/features/wallet/wallet-feature-balance'

const WALLET_DISCONNECT_TOAST_ID = 'wallet-disconnect-error'

export function WalletFeatureAccount({ account, disconnect }: { account: Account; disconnect: () => Promise<void> }) {
  const label = account.label ?? 'Mobile wallet'
  const { toast } = useToast()
  const open = useWalletRequest()
  const busy = !!open
  const isDisconnecting = open?.kind === 'disconnect'
  const { data: skrDomain } = useGetPrimarySkrDomain(account.address)
  const { data: isSeekerVerified } = useHasSeekerGenesisToken(account.address)

  const handleDisconnect = () => oneWalletRequest({ kind: 'disconnect' }, askWallet)

  async function askWallet() {
    try {
      toast.hide(WALLET_DISCONNECT_TOAST_ID)
      await disconnect()
    } catch (error) {
      toast.show({
        description: formatError(error),
        id: WALLET_DISCONNECT_TOAST_ID,
        label: 'Could not disconnect wallet',
        placement: 'top',
        variant: 'danger',
      })
    }
  }

  return (
    <View
      style={[
        gradient(150, ['#9945FF', '#6424C4']),
        { borderRadius: 28, gap: 14, overflow: 'hidden', paddingHorizontal: 18, paddingVertical: 20 },
      ]}
    >
      <Rings />
      <View style={{ gap: 6, paddingRight: 70 }}>
        <T color="#FFFFFF" f="semi" size={14}>
          {label}
        </T>
        <T color="#FFFFFF" f="big" lh={35} size={30}>
          {skrDomain ?? ellipsify(account.address)}
        </T>
        {skrDomain ? (
          <T color="#FFFFFF" size={14}>
            {ellipsify(account.address)}
          </T>
        ) : null}
      </View>
      {isSeekerVerified ? <Sticker label="Seeker verified" turn={-3} /> : null}
      <WalletFeatureBalance account={account} />
      <Pressable
        accessibilityLabel="Disconnect wallet"
        accessibilityRole="button"
        accessibilityState={{ busy: isDisconnecting, disabled: busy }}
        disabled={busy}
        onPress={() => void handleDisconnect()}
        style={({ pressed }) => ({
          alignItems: 'center',
          backgroundColor: 'rgba(30,6,70,0.42)',
          borderColor: 'rgba(255,255,255,0.22)',
          borderRadius: 999,
          borderWidth: 1,
          flexDirection: 'row',
          gap: 8,
          justifyContent: 'center',
          minHeight: 48,
          opacity: busy ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        <Icon color="#FFFFFF" name="power" size={18} />
        <T color="#FFFFFF" f="button" size={15}>
          {isDisconnecting ? 'Disconnecting' : 'Disconnect'}
        </T>
      </Pressable>
    </View>
  )
}

// The lime and blue arcs in the corner of the design's wallet card.
function Rings() {
  const ring = (size: number, width: number, color: string, right: number, top: number) => (
    <View
      pointerEvents="none"
      style={{
        borderColor: color,
        borderRadius: size,
        borderWidth: width,
        height: size,
        position: 'absolute',
        right,
        top,
        width: size,
      }}
    />
  )
  return (
    <>
      {ring(206, 18, LIME, -96, -100)}
      {ring(132, 7, '#7CC4FF', -62, -66)}
    </>
  )
}
