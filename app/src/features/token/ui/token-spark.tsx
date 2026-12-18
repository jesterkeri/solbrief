import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Line, Polyline } from 'react-native-svg'

import { usePalette } from '@/features/brief/ui/brief-ui'

// A small one-series line: no axes, no legend, a quiet baseline. The numbers it shows are always written out beside
// it as text, and `label` says them to a screen reader. `mark` is one point to ring, such as the 7-day high.
export function Spark({
  height = 88,
  label,
  mark,
  values,
}: {
  height?: number
  label: string
  mark?: { index: number; value: number }
  values: number[]
}) {
  const c = usePalette()
  const [width, setWidth] = useState(0)
  const pad = 6
  const all = mark ? [...values, mark.value] : values
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const span = hi - lo || 1
  const x = (i: number) => pad + (values.length > 1 ? (i / (values.length - 1)) * (width - 2 * pad) : 0)
  const y = (v: number) => pad + (1 - (v - lo) / span) * (height - 2 * pad)
  return (
    <View
      accessibilityLabel={label}
      accessibilityRole="image"
      accessible
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height }}
    >
      {width > 0 && values.length > 1 ? (
        <Svg height={height} width={width}>
          <Line stroke={c.line} strokeWidth={1} x1={0} x2={width} y1={height - 1} y2={height - 1} />
          <Polyline
            fill="none"
            points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
            stroke={c.primary}
            strokeLinejoin="round"
            strokeWidth={2}
          />
          {mark ? (
            <Circle cx={x(mark.index)} cy={y(mark.value)} fill={c.bg} r={4.5} stroke={c.primary} strokeWidth={2} />
          ) : null}
        </Svg>
      ) : null}
    </View>
  )
}
