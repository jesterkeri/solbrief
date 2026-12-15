import type { ImageSourcePropType } from 'react-native'

// Artwork of the approved design (solbrief-design/design/preview), drawn to transparent webp at 2x or 3x.
export const ART = {
  bell: require('../../../../assets/design/bell.webp'),
  bell3d: require('../../../../assets/design/bell3d.webp'),
  brief: require('../../../../assets/design/brief.webp'),
  bubble: require('../../../../assets/design/bubble.webp'),
  bubbleLilac: require('../../../../assets/design/bubble_lilac.webp'),
  case: require('../../../../assets/design/case.webp'),
  coin: require('../../../../assets/design/coin.webp'),
  eye: require('../../../../assets/design/eye.webp'),
  laptop: require('../../../../assets/design/laptop.webp'),
  planet: require('../../../../assets/design/planet.webp'),
  solanaWord: require('../../../../assets/design/solana-word.webp'),
  solcoin: require('../../../../assets/design/solcoin.webp'),
  trophy: require('../../../../assets/design/trophy.webp'),
  tube: require('../../../../assets/design/tube.webp'),
} satisfies Record<string, ImageSourcePropType>

const TOKEN_LOGOS: Record<string, ImageSourcePropType> = {
  BONK: require('../../../../assets/design/token-bonk.webp'),
  HNT: require('../../../../assets/design/token-hnt.webp'),
  JTO: require('../../../../assets/design/token-jto.webp'),
  JUP: require('../../../../assets/design/token-jup.webp'),
  ORCA: require('../../../../assets/design/token-orca.webp'),
  PYTH: require('../../../../assets/design/token-pyth.webp'),
  RAY: require('../../../../assets/design/token-ray.webp'),
  RENDER: require('../../../../assets/design/token-render.webp'),
  SOL: require('../../../../assets/design/token-sol.webp'),
  WIF: require('../../../../assets/design/token-wif.webp'),
}

// A token's logo, or undefined when the app has none (the caller draws its first letter instead).
export const tokenLogo = (symbol: string | undefined): ImageSourcePropType | undefined =>
  symbol !== undefined && Object.hasOwn(TOKEN_LOGOS, symbol) ? TOKEN_LOGOS[symbol] : undefined
