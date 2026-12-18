import type { ComponentProps } from 'react'
import { useEffect, useState } from 'react'
import { Keyboard, Pressable, View } from 'react-native'
import type { Tabs } from 'expo-router/js-tabs'

import { Icon, type IconName } from '@/features/brief/ui/icons'
import { useInSetup } from '@/features/brief/data/profile-store'
import { T, useInsets, usePalette } from '@/features/brief/ui/brief-ui'

type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0]

const TABS: Record<string, { icon: IconName; label: string }> = {
  discover: { icon: 'discover', label: 'Discover' },
  index: { icon: 'brief', label: 'Brief' },
  settings: { icon: 'settings', label: 'Settings' },
  wallet: { icon: 'wallet', label: 'Wallet' },
}

// The bar goes away while the keyboard is open, so it does not ride up over the field being typed in.
function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const subs = [
      Keyboard.addListener('keyboardDidShow', () => setOpen(true)),
      Keyboard.addListener('keyboardDidHide', () => setOpen(false)),
    ]
    return () => subs.forEach((s) => s.remove())
  }, [])
  return open
}

// The design's floating tab bar: a white pill with the open tab's name, purple circles for the others.
// The event page is not a tab, and setup is one path to its end: each has its own buttons, so no bar there.
export function ShellUiTabBar({ emitter, navigateToTab, state }: Props) {
  const c = usePalette()
  const insets = useInsets()
  const inSetup = useInSetup()
  const typing = useKeyboardOpen()
  const open = state.routes[state.index]
  if (typing || !open || !(open.name in TABS) || (inSetup && open.name === 'index')) return null
  return (
    <View
      accessibilityRole="tablist"
      pointerEvents="box-none"
      style={{
        bottom: Math.max(insets.bottom, 10) + 10,
        flexDirection: 'row',
        gap: 10,
        justifyContent: 'center',
        left: 0,
        position: 'absolute',
        right: 0,
      }}
    >
      {state.routes.map((route) => {
        const tab = TABS[route.name]
        if (!tab) return null
        const on = route.key === open.key
        return (
          <Pressable
            accessibilityLabel={tab.label}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            key={route.key}
            onPress={() => {
              const event = emitter.emit({ canPreventDefault: true, target: route.key, type: 'tabPress' })
              if (!on && !event.defaultPrevented) navigateToTab(route.key)
            }}
            style={({ pressed }) => ({
              alignItems: 'center',
              backgroundColor: on ? c.navOn : c.nav,
              borderColor: on ? c.navOn : c.glassLine,
              borderRadius: 29,
              borderWidth: 1.5,
              elevation: 8,
              flexDirection: 'row',
              height: 58,
              justifyContent: 'center',
              minWidth: 58,
              paddingLeft: on ? 18 : 0,
              paddingRight: on ? 22 : 0,
              transform: [{ scale: pressed ? 0.95 : 1 }],
            })}
          >
            <Icon color={on ? c.navOnInk : c.ink} name={tab.icon} size={22} />
            {/* The name stays in the tree at no width for a closed tab, as in the design. */}
            <View style={{ maxWidth: on ? undefined : 0, overflow: 'hidden', paddingLeft: on ? 8 : 0 }}>
              <T color={on ? c.navOnInk : c.ink} f="button" numberOfLines={1} size={16}>
                {tab.label}
              </T>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}
