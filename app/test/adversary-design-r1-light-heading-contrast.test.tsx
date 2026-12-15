/// <reference types="jest" />
// Adversary design r1. In the light theme the quiet first part of every page headline ("Your brief, Ana",
// "Wallet", "Settings", "Demo replay"...) is drawn in `dim` (#A79FB8) on the page, which is #F4F1FA with a
// #E6DAFF wash at the top where the headline sits: about 2.3:1 and 1.9:1. It carries the person's own name in
// "Your brief, <name>", so it is information, not decoration, and even 44 px text needs 3:1 (WCAG AA large
// text). Spec 5: text is readable against its background in both themes.
import { render, screen } from '@testing-library/react-native'
import { StyleSheet, type ViewStyle } from 'react-native'

jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: true }) }))

const { Heading, Screen } = require('@/features/brief/ui/brief-ui')

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const lum = (c: number[]) => {
  const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(rgb(a)), lum(rgb(b))].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}

test('the quiet half of a headline is readable on the light page, wash included', async () => {
  const name = 'Your brief, Ana'
  const { toJSON } = await render(
    <Screen>
      <Heading dim={name} title="One thing today." />
    </Screen>,
  )
  const dim = StyleSheet.flatten(screen.getByText(name).props.style).color as string
  // The page colours the heading sits on: the root's backgroundColor and the Backdrop's top-to-page wash.
  const root = toJSON() as unknown as { props: { style: ViewStyle } }
  const page = StyleSheet.flatten(root.props.style)!.backgroundColor as string
  const wash = JSON.stringify(toJSON()).match(/linear-gradient\(180deg, (#[0-9A-Fa-f]{6})/)![1]!
  const low = [page, wash]
    .map((bg) => `${dim} on ${bg} = ${contrast(dim, bg).toFixed(2)}:1`)
    .filter((_, i) => contrast(dim, [page, wash][i]!) < 3)
  expect(low).toEqual([])
})
