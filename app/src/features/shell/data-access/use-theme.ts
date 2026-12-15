import * as SystemUI from 'expo-system-ui'
import { useEffect } from 'react'
import { Uniwind, useUniwind } from 'uniwind'

export type Theme = 'dark' | 'light' | 'system'
export type ThemeOption = { label: string; name: Theme }

// The design's colours (features/brief/ui/brief-ui.tsx has the rest).
const TINT_DARK = '#D4BBFF'
const TINT_LIGHT = '#7A2FDE'
const BG_DARK = '#0B0710'
const BG_LIGHT = '#F4F1FA'
const FG_DARK = '#F5F2FA'
const FG_LIGHT = '#120C1C'
const MUTED_DARK = '#A29DB5'
const MUTED_LIGHT = '#6B6478'

const themes: ThemeOption[] = [
  { label: 'Dark', name: 'dark' },
  { label: 'Light', name: 'light' },
  { label: 'System', name: 'system' },
]

export interface UseThemeResult {
  activeTheme: Theme
  backgroundColor: string
  foregroundColor: string
  iconColor: { default: string; selected: string }
  indicatorColor: string
  isDark: boolean
  isLight: boolean
  mutedColor: string
  navigationHeaderOptions: {
    headerShadowVisible: false
    headerStyle: { backgroundColor: string }
    headerTitleAlign: 'left'
    headerTintColor: string
    headerTitleStyle: { color: string }
  }
  theme: 'dark' | 'light'
  themes: ThemeOption[]
  tintColor: string
}

export function setTheme(theme: Theme) {
  Uniwind.setTheme(theme)
}

export function useTheme(): UseThemeResult {
  const { hasAdaptiveThemes, theme } = useUniwind()
  const isDark = theme === 'dark'
  const isLight = theme === 'light'
  const backgroundColor = isLight ? BG_LIGHT : BG_DARK
  const foregroundColor = isLight ? FG_LIGHT : FG_DARK
  const tintColor = isLight ? TINT_LIGHT : TINT_DARK
  const mutedColor = isLight ? MUTED_LIGHT : MUTED_DARK

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(backgroundColor).catch(() => undefined)
  }, [backgroundColor])

  return {
    activeTheme: hasAdaptiveThemes ? 'system' : theme,
    backgroundColor,
    foregroundColor,
    iconColor: { default: mutedColor, selected: tintColor },
    indicatorColor: isLight ? '#E6DAFF' : '#33205C',
    isDark,
    isLight,
    mutedColor,
    navigationHeaderOptions: {
      headerShadowVisible: false,
      headerStyle: { backgroundColor },
      headerTitleAlign: 'left',
      headerTintColor: tintColor,
      headerTitleStyle: { color: foregroundColor },
    },
    theme,
    themes,
    tintColor,
  }
}
