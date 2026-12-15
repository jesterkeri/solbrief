import { Pressable, View } from 'react-native'

import { Icon, type IconName } from '@/features/brief/ui/icons'
import { INK, LILAC, T, usePalette } from '@/features/brief/ui/brief-ui'
import type { Theme } from '@/features/shell/data-access/use-theme'
import { setTheme, useTheme } from '@/features/shell/data-access/use-theme'

const themeIcons: Record<Theme, IconName> = { dark: 'moon', light: 'sun', system: 'phone' }

export function ShellUiThemeSwitcher() {
  const c = usePalette()
  const { activeTheme, themes } = useTheme()
  return (
    <View
      style={{
        backgroundColor: c.glass,
        borderColor: c.line,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: 'row',
        padding: 4,
      }}
    >
      {themes.map(({ label, name }) => {
        const on = activeTheme === name
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            key={name}
            onPress={() => setTheme(name)}
            style={{
              alignItems: 'center',
              backgroundColor: on ? LILAC : 'transparent',
              borderRadius: 999,
              flex: 1,
              flexDirection: 'row',
              gap: 8,
              justifyContent: 'center',
              minHeight: 46,
            }}
          >
            <Icon color={on ? INK : c.ink2} name={themeIcons[name]} size={18} />
            <T color={on ? INK : c.ink2} f="bold" size={14}>
              {label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}
