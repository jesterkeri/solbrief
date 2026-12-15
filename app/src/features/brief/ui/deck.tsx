import { useState } from 'react'
import { Animated, PanResponder, Pressable, View } from 'react-native'

import type { BriefItem } from '@/features/brief/data/brief-types'
import { CARD, gradient, INK, T, usePalette } from '@/features/brief/ui/brief-ui'
import { eventLook } from '@/features/brief/ui/event-look'
import { Icon } from '@/features/brief/ui/icons'

// How far a card is dragged before letting go moves to another one; a quick flick needs less.
const FAR = 80
const FLICK = 0.5

// The front card follows the finger sideways; up and down still scroll the page. It owns its position, so the
// next card (a new key) starts in place. A vertical drag never claims the touch, and neither does a tap.
function Draggable({ children, onSwiped }: { children: React.ReactNode; onSwiped: (by: 1 | -1) => void }) {
  const [x] = useState(() => new Animated.Value(0))
  const back = () => Animated.spring(x, { bounciness: 6, toValue: 0, useNativeDriver: true }).start()
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => x.setValue(g.dx),
      onPanResponderRelease: (_, g) => {
        const flicked = Math.abs(g.vx) > FLICK && Math.abs(g.dx) > FAR / 3 && g.vx > 0 === g.dx > 0
        if (Math.abs(g.dx) < FAR && !flicked) return back()
        const left = g.dx < 0
        Animated.timing(x, { duration: 160, toValue: left ? -480 : 480, useNativeDriver: true }).start(
          // Cut short by the button or another touch: that one moves the deck, not this swipe as well.
          ({ finished }) => finished && onSwiped(left ? 1 : -1),
        )
      },
      onPanResponderTerminate: back,
      onPanResponderTerminationRequest: () => false,
    }),
  )
  const rotate = x.interpolate({ inputRange: [-480, 480], outputRange: ['-14deg', '14deg'] })
  return (
    <Animated.View testID="deck-front" {...pan.panHandlers} style={{ transform: [{ translateX: x }, { rotate }] }}>
      {children}
    </Animated.View>
  )
}

// The brief as a deck: today's one in front, the edges of the next cards behind it. Swipe left for the next,
// right for the one before. The button does the same for anyone who cannot swipe, such as with TalkBack.
export function Deck({ items, render }: { items: BriefItem[]; render: (item: BriefItem) => React.ReactNode }) {
  const c = usePalette()
  const [step, setStep] = useState(0)
  const n = items.length
  const at = (k: number) => ((k % n) + n) % n
  const front = items[at(step)]
  const behind = items.length > 1 ? [2, 1].filter((k) => k < n).map((k) => ({ item: items[at(step + k)], k })) : []
  if (!front) return null
  if (n === 1) return render(front)
  return (
    <View style={{ gap: 14 }}>
      <View style={{ marginRight: 14 }}>
        {behind.map(({ item, k }) => (
          <View
            key={k}
            pointerEvents="none"
            style={[
              gradient(135, CARD[item.push ? 'purple' : eventLook(item.event).colour]),
              {
                borderColor: INK,
                borderRadius: 30,
                borderWidth: 2.5,
                height: 290,
                left: 0,
                position: 'absolute',
                right: 0,
                top: 4,
                transform: [{ translateX: 8 * k }, { translateY: 6 * k }, { rotate: `${2.6 * k}deg` }],
              },
            ]}
          />
        ))}
        <Draggable key={step} onSwiped={(by) => setStep((s) => s + by)}>
          {render(front)}
        </Draggable>
      </View>
      <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }}>
        <T accessibilityLiveRegion="polite" color={c.ink3} size={13}>
          {`${at(step) + 1} of ${n}. Swipe the card to see more.`}
        </T>
        <Pressable
          accessibilityLabel="Next card"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => setStep((s) => s + 1)}
          style={({ pressed }) => ({
            alignItems: 'center',
            backgroundColor: c.chip,
            borderColor: c.outline,
            borderRadius: 999,
            borderWidth: 1,
            height: 44,
            justifyContent: 'center',
            opacity: pressed ? 0.8 : 1,
            width: 44,
          })}
        >
          <Icon color={c.ink} name="arrow" size={18} />
        </Pressable>
      </View>
    </View>
  )
}
