import { useContext, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
  type ImageSourcePropType,
  type ScrollViewProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'

import { ART, tokenLogo } from '@/features/brief/ui/art'
import { Icon, type IconName } from '@/features/brief/ui/icons'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { useUpdateCardSpace } from '@/features/shell/data-access/use-update-card-space'

// Colours, type and shapes of the approved design (solbrief-design/design/preview/index.html). Dark first.
const DARK = {
  bad: '#FF9B8F',
  bg: '#0B0710',
  bgTop: '#1A1030',
  btn: '#F5F2FA',
  chip: 'rgba(255,255,255,0.08)',
  dim: '#6E6878',
  glass: 'rgba(30,22,46,0.72)',
  glassLine: 'rgba(155,92,246,0.45)',
  ink: '#F5F2FA',
  ink2: '#BDB5CC',
  ink3: '#A29DB5',
  line: 'rgba(255,255,255,0.12)',
  nav: '#33205C',
  navOn: '#FFFFFF',
  navOnInk: '#0E0B14',
  onbtn: '#0B0710',
  onprimary: '#3F0089',
  outline: '#8F889C',
  primary: '#D4BBFF',
  tag: '#F4F3F6',
  tagInk: '#0E0B14',
  track: '#2A2631',
}
const LIGHT: typeof DARK = {
  bad: '#B3261E',
  bg: '#F4F1FA',
  bgTop: '#E6DAFF',
  btn: '#120C1C',
  chip: 'rgba(18,12,28,0.06)',
  dim: '#7E7592',
  glass: 'rgba(255,255,255,0.86)',
  glassLine: 'rgba(122,47,222,0.28)',
  ink: '#120C1C',
  ink2: '#4C4559',
  ink3: '#645D71',
  line: 'rgba(18,12,28,0.12)',
  nav: '#DCC8FF',
  navOn: '#120C1C',
  navOnInk: '#FFFFFF',
  onbtn: '#F4F1FA',
  onprimary: '#FFFFFF',
  outline: '#7D768B',
  primary: '#7A2FDE',
  tag: '#FFFFFF',
  tagInk: '#0E0B14',
  track: '#DDD5EA',
}
export type Palette = typeof DARK

// The same in both themes: these sit on their own coloured shapes.
export const SOLANA_PURPLE = '#9945FF'
export const LIME = '#C6F36B'
export const LIME_INK = '#1F2A00'
export const LILAC = '#CDB4FF'
export const INK = '#0E0B14'
export const CARD = {
  amber: ['#FFD66B', '#FFC13D'],
  lime: ['#C6F36B', '#A9E046'],
  purple: ['#9945FF', '#7A2FDE'],
  sky: ['#7CC4FF', '#56A9F2'],
} as const
export type CardColour = keyof typeof CARD
export const gradient = (angle: number, [a, b]: readonly [string, string]): ViewStyle => ({
  backgroundColor: a,
  backgroundImage: `linear-gradient(${angle}deg, ${a}, ${b})`,
})

export function usePalette(): Palette {
  const { isLight } = useTheme()
  return isLight ? LIGHT : DARK
}

// Font files named in app.json (expo-font). Each is one weight, so no fontWeight is set beside them:
// Android would look for a bold of that file and fall back to the system font.
export const FONT = {
  big: 'SBDisplay-W72-950',
  body: 'GoogleSansFlex-400',
  bold: 'GoogleSansFlex-700',
  brand: 'SBDisplay-W80-800',
  button: 'SBDisplay-W100-800',
  display: 'SBDisplay-W72-850',
  line: 'SBDisplay-W88-700',
  semi: 'GoogleSansFlex-600',
  tag: 'SBDisplay-W76-880',
} as const

type TProps = TextProps & { color?: string; f?: keyof typeof FONT; lh?: number; size?: number }

// Every text in the brief: a font of the design, its size and line height, in the theme's ink.
export function T({ color, f = 'body', lh, size = 15, style, ...rest }: TProps) {
  const c = usePalette()
  return (
    <Text
      {...rest}
      style={[
        { color: color ?? c.ink, fontFamily: FONT[f], fontSize: size, includeFontPadding: false },
        lh ? { lineHeight: lh } : null,
        style,
      ]}
    />
  )
}

// Zero when no provider is above it (tests), so a screen never needs one to draw.
export function useInsets() {
  const i = useContext(SafeAreaInsetsContext)
  return { bottom: i?.bottom ?? 0, top: i?.top ?? 0 }
}

// Room for the floating tab bar under the last line of a tab screen.
export const NAV_SPACE = 112

const FILL = { bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 } as const

// The dark page with the purple tube behind it.
export function Backdrop({ flat, tube = flat ? 0.42 : 0.24 }: { flat?: boolean; tube?: number }) {
  const c = usePalette()
  const { isLight } = useTheme()
  return (
    <View pointerEvents="none" style={[FILL, { backgroundColor: c.bg, overflow: 'hidden' }]}>
      {flat ? null : (
        <View style={[FILL, { backgroundImage: `linear-gradient(180deg, ${c.bgTop} 0%, ${c.bg} 70%)` }]} />
      )}
      <Image
        accessible={false}
        resizeMode="cover"
        source={ART.tube}
        style={{ height: '100%', opacity: isLight ? tube * 0.5 : tube, position: 'absolute', width: '100%' }}
      />
    </View>
  )
}

// A scrolling page: the backdrop, the safe area, and room for the tab bar.
export function Screen({
  children,
  contentStyle,
  ...rest
}: ScrollViewProps & { children: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  const c = usePalette()
  const insets = useInsets()
  // Clear of the update card too while it shows (Codex updates r1, 11).
  const { space } = useUpdateCardSpace()
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Backdrop />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        {...rest}
        contentContainerStyle={[
          {
            gap: 22,
            paddingBottom: Math.max(NAV_SPACE + insets.bottom, space),
            paddingHorizontal: 20,
            paddingTop: Math.max(insets.top, 24) + 22,
          },
          contentStyle,
        ]}
      >
        {children}
      </ScrollView>
    </View>
  )
}

// The big two-tone headline. `dim` is the quiet first part; both are read as one heading.
export function Heading({ dim, title, sub }: { dim?: string; title?: string; sub?: string }) {
  const c = usePalette()
  return (
    <View style={{ gap: 8 }}>
      <View
        accessibilityLabel={dim ? [dim, title].filter(Boolean).join('. ') : undefined}
        accessibilityRole={dim ? 'header' : undefined}
        accessible={!!dim}
      >
        {dim ? (
          <T color={c.dim} f="display" lh={44} size={44}>
            {dim}
          </T>
        ) : null}
        {title ? (
          <T accessibilityRole={dim ? undefined : 'header'} f="display" lh={44} size={44}>
            <TwoTone text={title} tone={dim ? undefined : c.dim} />
          </T>
        ) : null}
      </View>
      {sub ? (
        <T color={c.ink2} lh={23} size={16}>
          {sub}
        </T>
      ) : null}
    </View>
  )
}

// "What should we | call you?": the first half of a long question is dimmed and has its own line.
function TwoTone({ text, tone }: { text: string; tone?: string }) {
  const words = text.split(' ')
  const n = Math.ceil(words.length / 2)
  if (!tone || words.length < 4) return text
  return (
    <>
      <Text style={{ color: tone }}>{words.slice(0, n).join(' ')}</Text>
      {`\n${words.slice(n).join(' ')}`}
    </>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <T accessibilityRole="header" f="button" lh={25} size={20}>
        {title}
      </T>
      {children}
    </View>
  )
}

// A small label. `lead` is the white "Today's one"; on a coloured card `onCard` keeps it readable.
export function Chip({
  label,
  onCard,
  tone = 'plain',
}: {
  label: string
  onCard?: 'dark' | 'light'
  tone?: 'plain' | 'lead'
}) {
  const c = usePalette()
  const lead = tone === 'lead'
  return (
    <View
      style={{
        backgroundColor: lead
          ? '#FFFFFF'
          : onCard === 'dark'
            ? 'rgba(14,11,20,0.28)'
            : onCard === 'light'
              ? 'rgba(255,255,255,0.62)'
              : c.chip,
        borderColor: lead ? INK : 'transparent',
        borderRadius: 999,
        borderWidth: lead ? 2 : 0,
        justifyContent: 'center',
        minHeight: 30,
        paddingHorizontal: lead ? 10 : 12,
        paddingVertical: 4,
      }}
    >
      <T color={lead || onCard === 'light' ? INK : onCard === 'dark' ? '#FFFFFF' : c.ink2} f="bold" size={13}>
        {label}
      </T>
    </View>
  )
}

// The tilted lime label.
export function Sticker({ label, style, turn = -4 }: { label: string; style?: StyleProp<ViewStyle>; turn?: number }) {
  return (
    <View
      style={[
        {
          alignSelf: 'flex-start',
          backgroundColor: LIME,
          borderRadius: 999,
          elevation: 4,
          paddingHorizontal: 14,
          paddingVertical: 7,
          transform: [{ rotate: `${turn}deg` }],
        },
        style,
      ]}
    >
      <T color={LIME_INK} f="bold" size={13}>
        {label}
      </T>
    </View>
  )
}

// A glass panel, or the purple one.
export function Box({
  children,
  style,
  tone = 'surf',
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  tone?: 'surf' | 'lead'
}) {
  const c = usePalette()
  return (
    <View
      style={[
        {
          backgroundColor: c.glass,
          borderColor: c.glassLine,
          borderRadius: 26,
          borderWidth: 1.5,
          gap: 12,
          padding: 18,
        },
        tone === 'lead' ? [gradient(150, CARD.purple), { borderColor: 'rgba(255,255,255,0.22)' }] : null,
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function Body({
  children,
  color,
  muted,
  style,
}: {
  children: ReactNode
  color?: string
  muted?: boolean
  style?: StyleProp<TextStyle>
}) {
  const c = usePalette()
  return (
    <T color={color ?? (muted ? c.ink3 : c.ink2)} lh={22} size={15} style={style}>
      {children}
    </T>
  )
}

// The pill buttons: `main` is the lilac one a page is for, `light` the white one, `quiet` has no fill.
export function MainButton({
  label,
  onPress,
  kind = 'main',
  disabled,
  busy,
  hint,
  icon,
}: {
  label: string
  onPress: () => void
  kind?: 'light' | 'main' | 'quiet'
  disabled?: boolean
  busy?: boolean
  hint?: string
  icon?: IconName
}) {
  const c = usePalette()
  const ink = kind === 'main' ? c.onprimary : kind === 'light' ? c.onbtn : c.ink
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!disabled }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: kind === 'main' ? c.primary : kind === 'light' ? c.btn : 'transparent',
        borderRadius: 999,
        flexDirection: 'row',
        gap: 10,
        justifyContent: 'center',
        minHeight: kind === 'quiet' ? 48 : 56,
        opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        paddingHorizontal: 24,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      {busy ? <ActivityIndicator color={ink} /> : icon ? <Icon color={ink} name={icon} /> : null}
      <T color={ink} f="button" size={16}>
        {label}
      </T>
    </Pressable>
  )
}

type ToggleProps = {
  art?: ImageSourcePropType
  disabled?: boolean
  label: string
  look?: 'card' | 'chip' | 'tag' | 'tile'
  on: boolean
  onPress: () => void
  sub?: string
  token?: string
  turn?: number
}

// One multi-select control in the four shapes the setup uses: a wide card with a drawing, a plain chip,
// a tilted tag, and a token tile.
export function Toggle({
  art,
  disabled = false,
  label,
  look = 'chip',
  on,
  onPress,
  sub,
  token,
  turn = 0,
}: ToggleProps) {
  const c = usePalette()
  const text = (on ? '✓ ' : '') + label
  const shape: Record<NonNullable<ToggleProps['look']>, ViewStyle> = {
    card: {
      alignItems: 'center',
      backgroundColor: on ? LILAC : c.glass,
      borderColor: on ? INK : c.line,
      borderRadius: 24,
      borderWidth: on ? 2.5 : 1.5,
      flexDirection: 'row',
      gap: 12,
      minHeight: 92,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    chip: {
      backgroundColor: on ? LILAC : c.glass,
      borderColor: on ? INK : c.line,
      borderRadius: 999,
      borderWidth: on ? 2 : 1.5,
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    tag: {
      backgroundColor: on ? SOLANA_PURPLE : c.tag,
      borderRadius: 999,
      elevation: 3,
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: 18,
      paddingVertical: 8,
    },
    tile: {
      alignItems: 'center',
      backgroundColor: on ? LILAC : c.glass,
      borderColor: on ? INK : c.line,
      borderRadius: 24,
      borderWidth: on ? 2.5 : 1.5,
      flexGrow: 1,
      gap: 8,
      paddingHorizontal: 6,
      paddingVertical: 14,
    },
  }
  const ink = look === 'tag' ? (on ? '#FFFFFF' : c.tagInk) : on ? INK : c.ink
  const ink2 = on ? 'rgba(14,11,20,0.72)' : c.ink3
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        shape[look],
        {
          opacity: disabled ? 0.45 : pressed ? 0.85 : 1,
          transform: [{ rotate: `${on ? -turn : turn}deg` }, { scale: pressed ? 0.97 : 1 }],
        },
      ]}
    >
      {art ? <Image accessible={false} source={art} style={{ height: 60, width: 60 }} /> : null}
      {token ? <TokenLogo size={46} symbol={token} /> : null}
      <View style={{ alignItems: look === 'tile' ? 'center' : 'stretch', flexShrink: 1, gap: 3 }}>
        <T
          color={ink}
          f={look === 'tag' ? 'brand' : look === 'chip' ? 'semi' : 'button'}
          size={look === 'card' ? 17 : 15}
          style={look === 'tag' ? { letterSpacing: 0.3, textTransform: 'uppercase' } : null}
        >
          {text}
        </T>
        {sub ? (
          <T
            color={ink2}
            lh={look === 'card' ? 19 : 16}
            size={look === 'card' ? 14 : 12}
            style={look === 'tile' ? { textAlign: 'center' } : null}
          >
            {sub}
          </T>
        ) : null}
      </View>
    </Pressable>
  )
}

// A round token logo; a token the app has no logo for gets its first letter, and so does one whose identity is not
// known (`letter`): a look-alike coin or pool must not wear the real token's logo (Discover adversary r3).
export function TokenLogo({
  letter,
  ring,
  size = 44,
  symbol,
}: {
  letter?: boolean
  ring?: boolean
  size?: number
  symbol: string
}) {
  const src = letter ? undefined : tokenLogo(symbol)
  const round: ViewStyle = {
    backgroundColor: src ? INK : SOLANA_PURPLE,
    borderColor: INK,
    borderRadius: size,
    borderWidth: ring ? 2.5 : 0,
    height: size,
    overflow: 'hidden',
    width: size,
  }
  return src ? (
    <View style={round}>
      <Image accessible={false} source={src} style={{ height: '100%', width: '100%' }} />
    </View>
  ) : (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[round, { alignItems: 'center', justifyContent: 'center' }]}
    >
      <T color="#FFFFFF" f="big" size={size * 0.46}>
        {/* The first character, whole: an emoji is two UTF-16 units (adversary r5). */}
        {[...symbol][0] ?? ''}
      </T>
    </View>
  )
}

type NoticeProps = { body?: string; inLink?: boolean; title: string; tone?: 'plain' | 'bad' }

// Read out when it appears. `inLink`: the link around it is the one thing to focus, not the notice too.
export function Notice({ body, inLink = false, title, tone = 'plain' }: NoticeProps) {
  const c = usePalette()
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      accessible={!inLink}
      style={{
        backgroundColor: tone === 'bad' ? 'rgba(255,110,92,0.14)' : c.glass,
        borderColor: tone === 'bad' ? 'rgba(255,110,92,0.4)' : c.line,
        borderRadius: 20,
        borderWidth: 1,
        gap: 4,
        padding: 16,
      }}
    >
      <T color={tone === 'bad' ? c.bad : c.ink} f="button" lh={21} size={15}>
        {title}
      </T>
      {body ? (
        <T color={c.ink2} lh={20} size={14}>
          {body}
        </T>
      ) : null}
    </View>
  )
}

// The round back button.
export function BackButton({
  color,
  fill = 'transparent',
  onPress,
}: {
  color: string
  fill?: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityLabel="Back"
      accessibilityRole="button"
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: fill,
        borderRadius: 24,
        height: 48,
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
        width: 48,
      })}
    >
      <Icon color={color} name="back" size={24} />
    </Pressable>
  )
}

// A row of a settings panel: an icon tile, a title, a line under it, and what is on the right.
export function Row({
  icon,
  last,
  right,
  sub,
  title,
}: {
  icon: IconName
  last?: boolean
  right?: ReactNode
  sub?: string
  title: string
}) {
  const c = usePalette()
  return (
    <View
      style={{
        alignItems: 'center',
        borderBottomColor: c.line,
        borderBottomWidth: last ? 0 : 1,
        flexDirection: 'row',
        gap: 12,
        minHeight: 68,
        paddingVertical: 12,
      }}
    >
      <View
        style={{
          alignItems: 'center',
          backgroundColor: LILAC,
          borderRadius: 12,
          height: 36,
          justifyContent: 'center',
          width: 36,
        }}
      >
        <Icon color={INK} name={icon} size={19} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T f="bold" lh={20} size={15}>
          {title}
        </T>
        {sub ? (
          <T color={c.ink3} lh={18} size={13}>
            {sub}
          </T>
        ) : null}
      </View>
      {right === undefined ? <Icon color={c.ink3} name="chevron" size={18} /> : right}
    </View>
  )
}

// How the purple switch looks; the row around it is the control.
export function SwitchLook({ on }: { on: boolean }) {
  const c = usePalette()
  return (
    <View
      style={{
        alignItems: on ? 'flex-end' : 'flex-start',
        backgroundColor: on ? SOLANA_PURPLE : c.track,
        borderRadius: 16,
        height: 32,
        justifyContent: 'center',
        paddingHorizontal: 4,
        width: 52,
      }}
    >
      <View style={{ backgroundColor: '#FFFFFF', borderRadius: 12, height: 24, width: 24 }} />
    </View>
  )
}
