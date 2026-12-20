import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg'

// The line icons of the approved design: 24 x 24, round joins, drawn in the text colour.
const ICONS = {
  arrow: <Path d="M5 12h14M13 6l6 6-6 6" />,
  back: <Path d="M15 5l-7 7 7 7" />,
  bell: (
    <>
      <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <Path d="M10 21h4" />
    </>
  ),
  brief: (
    <>
      <Path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
      <Path d="M9 9h6M9 13h6M9 17h3" />
    </>
  ),
  check: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
  chevron: <Path d="M9 5l7 7-7 7" />,
  clock: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M12 7v5l3.5 2" />
    </>
  ),
  coins: (
    <>
      <Ellipse cx="9" cy="7" rx="6" ry="3" />
      <Path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7" />
      <Path d="M9 15v2c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3" />
    </>
  ),
  discover: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
  external: <Path d="M9 5H5v14h14v-4M13 5h6v6M19 5l-9 9" />,
  moon: <Path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  person: (
    <>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4.5 20c1.2-3.6 4-5 7.5-5s6.3 1.4 7.5 5" />
    </>
  ),
  phone: (
    <>
      <Rect height="18" rx="3" width="11" x="6.5" y="3" />
      <Path d="M11 18h2" />
    </>
  ),
  play: (
    <>
      <Circle cx="12" cy="12" r="9" />
      <Path d="M10 8.5l5.5 3.5-5.5 3.5z" />
    </>
  ),
  power: <Path d="M12 3v8M7 6.5a8 8 0 1 0 10 0" />,
  refresh: <Path d="M20 5v5h-5M4 19v-5h5M19 10a7.5 7.5 0 0 0-13-3L4 9M5 14a7.5 7.5 0 0 0 13 3l2-2" />,
  server: (
    <>
      <Rect height="6.5" rx="2" width="16" x="4" y="4.5" />
      <Rect height="6.5" rx="2" width="16" x="4" y="13" />
      <Path d="M8 7.8h.01M8 16.3h.01" />
    </>
  ),
  settings: (
    <>
      <Circle cx="12" cy="12" r="3" />
      <Path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  sun: (
    <>
      <Circle cx="12" cy="12" r="4" />
      <Path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" />
    </>
  ),
  wallet: (
    <>
      <Path d="M3 7a2 2 0 0 1 2-2h13v4" />
      <Path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z" />
      <Circle cx="16" cy="14.5" r="1.2" />
    </>
  ),
}
export type IconName = keyof typeof ICONS

export function Icon({ color, name, size = 20 }: { color: string; name: IconName; size?: number }) {
  return (
    <Svg
      accessibilityElementsHidden
      fill="none"
      height={size}
      importantForAccessibility="no-hide-descendants"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      viewBox="0 0 24 24"
      width={size}
    >
      {ICONS[name]}
    </Svg>
  )
}

// The Sol Brief mark: a page with a purple dot.
export function BrandMark({ bg, ink, size = 30 }: { bg: string; ink: string; size?: number }) {
  return (
    <Svg height={size} viewBox="0 0 44 44" width={size}>
      <Rect fill={ink} height="44" rx="12.5" width="44" />
      <Rect fill={bg} height="4" rx="2" width="22" x="11" y="15" />
      <Rect fill={bg} height="4" opacity={0.7} rx="2" width="13" x="11" y="25" />
      <Circle cx="31" cy="27" fill="#9945FF" r="3.4" />
    </Svg>
  )
}

// The line drawings behind a card: water for liquidity, stars for work, brackets for code, a climb for prices.
export type MotifName = 'code' | 'price' | 'water' | 'work'
const MOTIFS: Record<MotifName, React.ReactNode> = {
  code: (
    <>
      <Path d="M232 70l-20 22 20 22M276 70l20 22-20 22M262 62l-18 60" />
      <Path d="M200 250h100M220 270h80" strokeDasharray="1 8" />
    </>
  ),
  price: (
    <>
      <Path d="M-10 262l60-18 46 10 52-34 44 14 50-46 44 8 50-40" />
      <Path d="M-10 284l60-18 46 10 52-34 44 14 50-46 44 8 50-40" strokeDasharray="1 8" />
    </>
  ),
  water: (
    <>
      <Path d="M-10 222c26-14 52-14 78 0s52 14 78 0 52-14 78 0 52 14 78 0 52-14 78 0" />
      <Path d="M-10 244c26-14 52-14 78 0s52 14 78 0 52-14 78 0 52 14 78 0 52-14 78 0" />
      <Path d="M-10 266c26-14 52-14 78 0s52 14 78 0 52-14 78 0 52 14 78 0 52-14 78 0" />
      <Path d="M262 152c-6 9-9 15-9 20a9 9 0 0 0 18 0c0-5-3-11-9-20z" />
      <Path d="M286 182c-4 6-6 10-6 13a6 6 0 0 0 12 0c0-3-2-7-6-13z" />
    </>
  ),
  work: (
    <>
      <Path d="M250 70l8 22 22 8-22 8-8 22-8-22-22-8 22-8z" />
      <Path d="M286 40l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
      <Path d="M150 262c34-20 60-6 90-34s30-40 30-52" strokeDasharray="2 9" />
    </>
  ),
}

export function Motif({ color, name, opacity = 0.4 }: { color: string; name: MotifName; opacity?: number }) {
  return (
    <Svg
      fill="none"
      height="100%"
      opacity={opacity}
      pointerEvents="none"
      preserveAspectRatio="none"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2.2}
      style={{ bottom: 0, left: 0, position: 'absolute', right: 0, top: 0 }}
      viewBox="0 0 320 300"
      width="100%"
    >
      {MOTIFS[name]}
    </Svg>
  )
}
