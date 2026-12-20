import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Image, ScrollView, View } from 'react-native'

import { ART } from '@/features/brief/ui/art'
import { BrandMark, Icon } from '@/features/brief/ui/icons'
import { Backdrop, INK, LILAC, MainButton, Sticker, T, useInsets, usePalette } from '@/features/brief/ui/brief-ui'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useUpdateCardSpace } from '@/features/shell/data-access/use-update-card-space'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'

// The first screen: what Sol Brief is, and a wallet if the person wants one. Nothing after it needs one.
// `onCancel` is there when a finished setup is being changed: it goes back with the old answers kept.
export function BriefConnect({ onCancel, onNext }: { onCancel?: () => void; onNext: () => void }) {
  const c = usePalette()
  const insets = useInsets()
  // Room for the update card, which floats over setup too (adversary updates r13).
  const { space } = useUpdateCardSpace()
  const { account, connect } = useMobileWallet()
  // The network the wallet is asked for, which Settings can change.
  const { cluster } = useAppCluster()
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop flat tube={0} />
      {/* Fills the screen, and scrolls when large text makes it taller, so the buttons are always reachable. */}
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: space }} showsVerticalScrollIndicator={false}>
        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 20,
            paddingTop: Math.max(insets.top, 24) + 12,
            zIndex: 1,
          }}
        >
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
            <BrandMark bg={c.bg} ink={c.ink} />
            <T accessibilityRole="header" f="brand" size={21}>
              Sol Brief
            </T>
          </View>
          <View
            accessibilityLabel={`Network: ${cluster.label}`}
            accessible
            style={{
              borderColor: c.ink,
              borderRadius: 999,
              borderWidth: 1.5,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <T f="bold" size={13}>
              {cluster.label}
            </T>
          </View>
        </View>

        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ flexGrow: 1, marginTop: -40, minHeight: 240, overflow: 'hidden' }}
        >
          <Image
            source={ART.planet}
            style={{ height: 420, marginTop: -210, position: 'absolute', right: -200, top: '54%', width: 420 }}
          />
          <Image
            source={ART.solcoin}
            style={{
              height: 252,
              left: '45%',
              marginLeft: -131,
              marginTop: -126,
              position: 'absolute',
              top: '54%',
              width: 262,
            }}
          />
          <Image
            source={ART.bell}
            style={{
              height: 104,
              left: 14,
              position: 'absolute',
              top: '12%',
              transform: [{ rotate: '-12deg' }],
              width: 104,
            }}
          />
          <Image
            source={ART.laptop}
            style={{
              bottom: '8%',
              height: 100,
              position: 'absolute',
              right: 18,
              transform: [{ rotate: '10deg' }],
              width: 100,
            }}
          />
          <Sticker label="One thing at a time" style={{ bottom: '5%', left: 48, position: 'absolute' }} />
        </View>

        <View style={{ gap: 2, paddingHorizontal: 24, paddingTop: 10 }}>
          <View
            accessibilityLabel="Only Solana, and only what matters to you."
            accessibilityRole="text"
            accessible
            style={{ alignItems: 'center' }}
          >
            <View style={{ alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
              <T f="line" lh={33} size={26}>
                {'Only '}
              </T>
              <Image source={ART.solanaWord} style={{ height: 17, marginTop: 2, width: 112 }} tintColor={c.ink} />
              <T f="line" lh={33} size={26}>
                , and only what
              </T>
            </View>
            <T f="line" lh={33} size={26} style={{ textAlign: 'center' }}>
              matters to you.
            </T>
          </View>
        </View>

        <View style={{ gap: 8, padding: 24, paddingBottom: Math.max(insets.bottom, 12) + 14, paddingTop: 20 }}>
          {account ? (
            <>
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: c.glass,
                  borderColor: c.line,
                  borderRadius: 22,
                  borderWidth: 1,
                  flexDirection: 'row',
                  gap: 14,
                  marginBottom: 4,
                  padding: 12,
                }}
              >
                <View
                  style={{
                    alignItems: 'center',
                    backgroundColor: LILAC,
                    borderRadius: 14,
                    height: 44,
                    justifyContent: 'center',
                    width: 44,
                  }}
                >
                  <Icon color={INK} name="wallet" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <T f="bold" size={15}>
                    {account.label ?? 'Wallet connected'}
                  </T>
                  <T color={c.ink2} size={14}>
                    {ellipsify(account.address)}
                  </T>
                </View>
                <Icon color={c.primary} name="check" size={22} />
              </View>
              <MainButton label="Continue" onPress={onNext} />
            </>
          ) : (
            <>
              <WalletUiConnectButton connect={connect} hint={`Asks your wallet to connect on ${cluster.label}.`}>
                Connect wallet
              </WalletUiConnectButton>
              <MainButton kind="quiet" label="Continue without a wallet" onPress={onNext} />
            </>
          )}
          {onCancel ? <MainButton kind="quiet" label="Cancel and keep my answers" onPress={onCancel} /> : null}
        </View>
      </ScrollView>
    </View>
  )
}
