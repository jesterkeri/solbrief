import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Link } from 'expo-router'
import { Image, Pressable } from 'react-native'

import { ART } from '@/features/brief/ui/art'
import { Body, Box, Heading, Row, Screen, T } from '@/features/brief/ui/brief-ui'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { WalletFeatureAccount } from '@/features/wallet/wallet-feature-account'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'

const PANEL = { gap: 0, paddingHorizontal: 14, paddingVertical: 2 }

export function WalletFeatureEntry() {
  const { account, connect, disconnect } = useMobileWallet()
  const { cluster } = useAppCluster()

  return (
    <Screen>
      <Heading dim="Wallet" title={account ? 'Your account.' : 'Not connected.'} />
      {account ? (
        <WalletFeatureAccount account={account} disconnect={disconnect} />
      ) : (
        <Box style={{ alignItems: 'stretch', paddingTop: 6 }}>
          <Image
            accessible={false}
            resizeMode="contain"
            source={ART.solcoin}
            style={{ alignSelf: 'center', height: 190, width: 200 }}
          />
          <T f="button" lh={26} size={20}>
            Connect to sign a note
          </T>
          <Body>
            Your brief works without a wallet. With one you can sign a short devnet note on a market event, and see your
            balance and activity here.
          </Body>
          <WalletUiConnectButton connect={connect}>Connect wallet</WalletUiConnectButton>
        </Box>
      )}
      <Box style={PANEL}>
        {account ? (
          <Link asChild href="/wallet/activity">
            <Pressable accessibilityRole="button">
              <Row icon="clock" sub={`Latest transactions on ${cluster.label}`} title="Activity" />
            </Pressable>
          </Link>
        ) : null}
        <Link asChild href="/wallet/cluster">
          <Pressable accessibilityRole="button">
            <Row icon="server" last sub="Change the network or its address" title={`Network: ${cluster.label}`} />
          </Pressable>
        </Link>
      </Box>
    </Screen>
  )
}
