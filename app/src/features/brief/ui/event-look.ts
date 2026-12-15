import type { BriefEvent } from '@/features/brief/data/brief-types'
import { ART } from '@/features/brief/ui/art'
import type { CardColour } from '@/features/brief/ui/brief-ui'
import type { MotifName } from '@/features/brief/ui/icons'

// The colour and the line drawing a kind of event has everywhere in the app.
export function eventLook(e: BriefEvent): { colour: CardColour; motif: MotifName } {
  if (e.type === 'liquidity_withdrawal') return { colour: 'purple', motif: 'water' }
  if (e.type === 'price_move') return { colour: 'lime', motif: 'price' }
  if (e.type === 'sdk_major') return { colour: 'sky', motif: 'code' }
  return { colour: 'amber', motif: 'work' }
}

// The drawing for an event that is not about a token.
export function eventArt(e: BriefEvent) {
  if (e.type === 'sdk_major') return ART.laptop
  if (e.type !== 'opportunity') return ART.coin
  return e.evidence.listingType === 'hackathon' ? ART.trophy : ART.case
}
