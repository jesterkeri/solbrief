/// <reference types="jest" />
// Adversary design r2. The connected wallet card (wallet-feature-account.tsx) is drawn on a purple gradient from
// #A259FF to #6424C4 with white text at 13 to 14 px: the wallet's name, the shortened address, "Balance", the
// "Last known value" line and the error line. White on #A259FF is 3.88:1, under the 4.5:1 that WCAG AA asks of
// small text, and the same value at the light end sits behind the wallet name and the address a judge reads to
// check which wallet is connected. Spec 5: text is readable against its background in both themes (the card is
// the same in both). With a .skr name the address drops to 14 px under it. The event page's purple (#9945FF) was set so white reaches 4.5:1; this card was not.
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))
jest.mock('heroui-native/toast', () => ({ useToast: () => ({ toast: { hide: jest.fn(), show: jest.fn() } }) }))
jest.mock('@/features/wallet/data-access/use-get-primary-skr-domain', () => ({
  useGetPrimarySkrDomain: () => ({ data: 'alice.skr' }),
}))
jest.mock('@/features/wallet/data-access/use-has-seeker-genesis-token', () => ({
  useHasSeekerGenesisToken: () => ({ data: false }),
}))
jest.mock('@/features/wallet/wallet-feature-balance', () => ({ WalletFeatureBalance: () => null }))

const { WalletFeatureAccount } = require('@/features/wallet/wallet-feature-account')

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const lum = (c: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test('the white text on the wallet card reaches 4.5:1 at both ends of its purple', async () => {
  const address = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
  const { toJSON } = await render(
    <WalletFeatureAccount account={{ address, label: 'Seed Vault' }} disconnect={async () => {}} />,
  )
  const root = toJSON() as unknown as { props: { style: unknown } }
  const stops = (StyleSheet.flatten(root.props.style as never).backgroundImage as string).match(/#[0-9A-Fa-f]{6}/g)!
  expect(stops).toHaveLength(2)
  const weak: string[] = []
  for (const text of [screen.getByText('Seed Vault'), screen.getByText(/^7xKX.*gAsU$/)]) {
    const style = StyleSheet.flatten(text.props.style)
    expect(String(style.color).toUpperCase()).toBe('#FFFFFF')
    for (const bg of stops) {
      const ratio = contrast('#FFFFFF', bg)
      if (ratio < 4.5)
        weak.push(
          `${String(text.props.children).slice(0, 12)} (${style.fontSize}px): white on ${bg} = ${ratio.toFixed(2)}:1`,
        )
    }
  }
  expect(weak).toEqual([])
})
