/// <reference types="jest" />
// Adversary design r1. On the token step of setup each tile shows the token's full name on one line
// (numberOfLines={1}) in a tile that is 31.5% of the width. On a 360-wide phone that leaves about 83 px for the
// name, so "Pudgy Penguins" (and with the system font size on Large, "Pyth Network" too) is cut off with an
// ellipsis, and a screen reader reads the cut text too. Spec 5: nothing cut off at a large font size on a
// 360-wide phone. The widths come from the repo's own font file (assets/fonts/GoogleSansFlex-400.ttf, the
// body font T uses), read with the small table reader below, so no number here is a guess.
import { fireEvent, render, screen } from '@testing-library/react-native'
import fs from 'fs'
import path from 'path'
import { StyleSheet } from 'react-native'

jest.mock('@/features/brief/brief-connect', () => require('./mock-connect'))
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => undefined }) }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {}, router: { navigate: jest.fn() } }))
jest.mock('@/features/shell/data-access/use-theme', () => ({ useTheme: () => ({ isLight: false }) }))

const { BriefFeatureSetup } = require('@/features/brief/brief-feature-setup')
const { $profile } = require('@/features/brief/data/profile-store')
const { EMPTY_PROFILE, STARTER_TOKENS } = require('@/features/brief/data/profile')

const SCREEN_WIDTH = 360
const SETUP_PADDING = 24 // contentContainerStyle padding of the setup scroll view
const FONT_SCALE = 1.15 // Android's "Large" font size

// Advance width of a string at a size, from a static TrueType font's cmap (format 4) and hmtx tables.
function textWidth(file: string, text: string, size: number) {
  const b = fs.readFileSync(file)
  const tables: Record<string, number> = {}
  for (let i = 0; i < b.readUInt16BE(4); i++)
    tables[b.toString('ascii', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16)
  const upm = b.readUInt16BE(tables.head + 18)
  const metrics = b.readUInt16BE(tables.hhea + 34)
  const cmap = tables.cmap
  let sub = -1
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const off = cmap + b.readUInt32BE(cmap + 8 + i * 8)
    if (b.readUInt16BE(off) === 4 && sub < 0) sub = off
  }
  const segs = b.readUInt16BE(sub + 6) / 2
  const ends = sub + 14
  const starts = ends + segs * 2 + 2
  const deltas = starts + segs * 2
  const ranges = deltas + segs * 2
  const glyph = (cp: number) => {
    for (let i = 0; i < segs; i++) {
      if (cp > b.readUInt16BE(ends + i * 2)) continue
      if (cp < b.readUInt16BE(starts + i * 2)) return 0
      const r = b.readUInt16BE(ranges + i * 2)
      if (r === 0) return (cp + b.readInt16BE(deltas + i * 2)) & 0xffff
      const g = b.readUInt16BE(ranges + i * 2 + r + (cp - b.readUInt16BE(starts + i * 2)) * 2)
      return g ? (g + b.readInt16BE(deltas + i * 2)) & 0xffff : 0
    }
    return 0
  }
  let units = 0
  for (const ch of text) units += b.readUInt16BE(tables.hmtx + 4 * Math.min(glyph(ch.codePointAt(0)!), metrics - 1))
  return (units * size) / upm
}

test('no token name on the setup tiles is cut off on a 360-wide phone at the Large font size', async () => {
  $profile.set(EMPTY_PROFILE)
  await render(<BriefFeatureSetup />)
  for (let i = 0; i < 3; i++) await fireEvent.press(screen.getByText('Continue'))
  await fireEvent.press(screen.getByText('Tokens and assets'))
  await fireEvent.press(screen.getByText('Continue'))

  const font = path.join(__dirname, '../assets/fonts/GoogleSansFlex-400.ttf')
  const cut: string[] = []
  for (const { name } of STARTER_TOKENS as { name: string }[]) {
    const sub = screen.getByText(name)
    // sub is inside: text column View > tile Pressable > 31.5% wrapper View
    const tile = sub.parent!.parent!
    const wrapper = tile.parent!
    const tileStyle = StyleSheet.flatten(tile.props.style)
    const share = parseFloat(String(StyleSheet.flatten(wrapper.props.style).width)) / 100
    const available =
      (SCREEN_WIDTH - 2 * SETUP_PADDING) * share -
      2 * (tileStyle.borderWidth ?? 0) -
      2 * (tileStyle.paddingHorizontal ?? 0)
    const size = StyleSheet.flatten(sub.props.style).fontSize * FONT_SCALE
    const lines = Math.ceil(textWidth(font, name, size) / available)
    const limit = sub.props.numberOfLines
    if (limit !== undefined && lines > limit)
      cut.push(`${name} (needs ${lines} lines of ${available.toFixed(0)} px, shows ${limit})`)
  }
  expect(cut).toEqual([])
})
