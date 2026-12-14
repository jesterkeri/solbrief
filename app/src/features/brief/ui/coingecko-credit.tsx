import * as Linking from 'expo-linking'
import { Alert, Text, type StyleProp, type TextStyle } from 'react-native'

import { COINGECKO_CREDIT, COINGECKO_CREDIT_URL } from '@/features/brief/data/describe-event'

// CoinGecko's attribution guide (brand.coingecko.com/resources/attribution-guide, read 2026-12-14) lists
// "Powered by CoinGecko API", linked to coingecko.com/en/api/, for both price and onchain data, placed
// next to the data. This is that credit, as a link.
export function CoinGeckoCredit({ className, style }: { className?: string; style?: StyleProp<TextStyle> }) {
  return (
    <Text
      accessibilityRole="link"
      className={className}
      onPress={() =>
        Linking.openURL(COINGECKO_CREDIT_URL).catch((e: unknown) =>
          Alert.alert('Could not open the link', e instanceof Error ? e.message : String(e)),
        )
      }
      style={[style, { textDecorationLine: 'underline' }]}
    >
      {COINGECKO_CREDIT}
    </Text>
  )
}
