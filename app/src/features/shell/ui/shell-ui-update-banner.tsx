import { Pressable, View } from 'react-native'

import { Body, MainButton, T, useInsets, usePalette } from '@/features/brief/ui/brief-ui'
import { useAppUpdate } from '@/features/shell/data-access/use-app-update'
import { useKeyboardOpen } from '@/features/shell/data-access/use-keyboard-open'

// A card above the tab bar once a new version has downloaded: restart now, or later (the next launch applies it).
export function ShellUiUpdateBanner() {
  const c = usePalette()
  const insets = useInsets()
  const u = useAppUpdate()
  // Like the tab bar, it steps aside while the keyboard is open, so it never covers the field being typed in
  // (adversary r3).
  const typing = useKeyboardOpen()
  if (!u.ready || typing) return null
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        // Solid, not the see-through glass of the cards: it floats over whatever screen is open.
        backgroundColor: c.bgTop,
        borderColor: c.glassLine,
        borderRadius: 26,
        borderWidth: 1.5,
        bottom: Math.max(insets.bottom, 10) + 96,
        gap: 12,
        left: 16,
        padding: 16,
        position: 'absolute',
        right: 16,
      }}
    >
      <T f="button" size={17}>
        A new version of Sol Brief is ready
      </T>
      <Body>It is already downloaded. Restart to use it now, or it opens next time you start the app.</Body>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <MainButton busy={u.restarting} label="Restart now" onPress={u.restart} />
        </View>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={u.later}>
          <T color={c.ink2} f="button" size={15}>
            Later
          </T>
        </Pressable>
      </View>
    </View>
  )
}
