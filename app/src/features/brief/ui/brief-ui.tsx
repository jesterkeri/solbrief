import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, Text, View, type ViewStyle } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'

// Colours from the approved design (design/ui, design/preview/index.html :1840-1841). Dark is the default.
const DARK = {
  bg: '#0B0710',
  btn: '#F5F2FA',
  chip: 'rgba(255,255,255,0.06)',
  ink: '#F5F2FA',
  ink2: '#BDB5CC',
  ink3: '#A29DB5',
  line: 'rgba(255,255,255,0.12)',
  onbtn: '#0B0710',
  onprimary: '#3F0089',
  primary: '#D4BBFF',
  sel: 'rgba(153,69,255,0.14)',
  surf: '#211E27',
  sheet: '#1A1720',
}
const LIGHT = {
  bg: '#F4F1FA',
  btn: '#120C1C',
  chip: 'rgba(18,12,28,0.06)',
  ink: '#120C1C',
  ink2: '#4C4559',
  ink3: '#6B6478',
  line: 'rgba(18,12,28,0.12)',
  onbtn: '#F4F1FA',
  onprimary: '#FFFFFF',
  primary: '#7A2FDE',
  sel: 'rgba(122,47,222,0.10)',
  surf: '#FFFFFF',
  sheet: '#FFFFFF',
}
export const SOLANA_PURPLE = '#9945FF'
export type Palette = typeof DARK

export function usePalette(): Palette {
  const { isLight } = useTheme()
  return isLight ? LIGHT : DARK
}

export function Heading({ title, sub }: { title: string; sub?: string }) {
  const c = usePalette()
  return (
    <View style={{ gap: 4 }}>
      <Text
        accessibilityRole="header"
        style={{ color: c.ink, fontSize: 32, fontWeight: '900', letterSpacing: -0.5, lineHeight: 34 }}
      >
        {title}
      </Text>
      {sub ? <Text style={{ color: c.ink2, fontSize: 16, lineHeight: 22 }}>{sub}</Text> : null}
    </View>
  )
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const c = usePalette()
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 19, fontWeight: '800' }}>
        {title}
      </Text>
      {children}
    </View>
  )
}

export function Chip({ label, tone = 'plain' }: { label: string; tone?: 'plain' | 'lead' }) {
  const c = usePalette()
  const lead = tone === 'lead'
  return (
    <View
      style={{
        backgroundColor: lead ? c.primary : c.chip,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 5,
      }}
    >
      <Text style={{ color: lead ? c.onprimary : c.ink2, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </View>
  )
}

export function Box({
  children,
  style,
  tone = 'surf',
}: {
  children: ReactNode
  style?: ViewStyle
  tone?: 'surf' | 'lead'
}) {
  const c = usePalette()
  return (
    <View
      style={[
        {
          backgroundColor: tone === 'lead' ? SOLANA_PURPLE + '22' : c.surf,
          borderColor: tone === 'lead' ? SOLANA_PURPLE : c.line,
          borderRadius: 24,
          borderWidth: 1,
          gap: 10,
          padding: 18,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: object }) {
  const c = usePalette()
  return <Text style={[{ color: muted ? c.ink3 : c.ink2, fontSize: 15, lineHeight: 21 }, style]}>{children}</Text>
}

export function MainButton({
  label,
  onPress,
  kind = 'main',
  disabled,
  busy,
  hint,
}: {
  label: string
  onPress: () => void
  kind?: 'main' | 'quiet'
  disabled?: boolean
  busy?: boolean
  hint?: string
}) {
  const c = usePalette()
  const main = kind === 'main'
  return (
    <Pressable
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ busy: !!busy, disabled: !!disabled }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: main ? c.btn : 'transparent',
        borderColor: c.line,
        borderRadius: 999,
        borderWidth: main ? 0 : 1,
        flexDirection: 'row',
        gap: 8,
        justifyContent: 'center',
        minHeight: 52,
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
        paddingHorizontal: 24,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      {busy ? <ActivityIndicator color={main ? c.onbtn : c.ink} /> : null}
      <Text style={{ color: main ? c.onbtn : c.ink, fontSize: 16, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  )
}

// A tappable pill for multi-select steps (skills, SDKs, groups).
type ToggleProps = { disabled?: boolean; label: string; on: boolean; onPress: () => void; sub?: string }

export function Toggle({ disabled = false, label, on, onPress, sub }: ToggleProps) {
  const c = usePalette()
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: on ? c.sel : c.chip,
        borderColor: on ? c.primary : c.line,
        borderRadius: sub ? 20 : 999,
        borderWidth: 1,
        gap: 2,
        opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        paddingHorizontal: 16,
        paddingVertical: sub ? 14 : 10,
      })}
    >
      <Text style={{ color: c.ink, fontSize: 15, fontWeight: '700' }}>{(on ? '✓ ' : '') + label}</Text>
      {sub ? <Text style={{ color: c.ink3, fontSize: 13, lineHeight: 18 }}>{sub}</Text> : null}
    </Pressable>
  )
}

export function Notice({ title, body, tone = 'plain' }: { title: string; body?: string; tone?: 'plain' | 'bad' }) {
  const c = usePalette()
  return (
    <View
      style={{
        backgroundColor: tone === 'bad' ? 'rgba(255,92,92,0.12)' : c.chip,
        borderRadius: 18,
        gap: 4,
        padding: 14,
      }}
    >
      <Text style={{ color: tone === 'bad' ? '#FF8A8A' : c.ink, fontSize: 15, fontWeight: '800' }}>{title}</Text>
      {body ? <Text style={{ color: c.ink2, fontSize: 14, lineHeight: 20 }}>{body}</Text> : null}
    </View>
  )
}
