// The shapes GET /brief returns (backend/src/brief.ts and backend/src/types.ts). Kept loose on purpose:
// every field the app reads is checked where it is used, so an older or newer backend cannot crash a screen.
export type BriefEventType = 'price_move' | 'liquidity_withdrawal' | 'opportunity' | 'sdk_major'

export type BriefEvent = {
  id: string
  type: BriefEventType
  observedAt: string
  subject: { token?: string; pool?: string; listingSlug?: string; pkg?: string }
  evidence: {
    source: 'coingecko' | 'superteam' | 'npm' | 'web'
    title?: string
    sponsor?: string
    superteamChapter?: boolean
    deadlineQuote?: string
    txSignature?: string
    amountUsd?: number
    pctMove?: number
    url?: string
    priceUsd?: number
    rewardToken?: string
    rewardAmount?: number
    listingType?: 'bounty' | 'project' | 'hackathon'
    version?: string
    major?: number
  }
  deadline?: string
  requirements?: { skills?: string[]; region?: string[]; eligibility?: string }
}

export type BriefItem = { event: BriefEvent; reasons: string[]; push: boolean }
export type Brief = { now: string; sample: boolean; push: string | null; runnerUp?: string; items: BriefItem[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const TYPES: readonly string[] = ['price_move', 'liquidity_withdrawal', 'opportunity', 'sdk_major']

// Keeps only items the screens can draw; a malformed one is dropped, not shown half-filled.
export function parseBrief(body: unknown): Brief {
  if (!isObj(body) || !Array.isArray(body.items) || typeof body.now !== 'string') {
    throw new Error('The brief from the server was not in the expected shape.')
  }
  const items: BriefItem[] = []
  for (const raw of body.items) {
    if (!isObj(raw) || !isObj(raw.event)) continue
    const e = raw.event
    if (typeof e.id !== 'string' || typeof e.type !== 'string' || !TYPES.includes(e.type)) continue
    if (typeof e.observedAt !== 'string' || !isObj(e.subject) || !isObj(e.evidence)) continue
    const reasons = Array.isArray(raw.reasons) ? raw.reasons.filter((r): r is string => typeof r === 'string') : []
    items.push({ event: e as unknown as BriefEvent, push: raw.push === true, reasons })
  }
  const push = typeof body.push === 'string' && items.some((i) => i.event.id === body.push) ? body.push : null
  return {
    items,
    now: body.now,
    push,
    sample: body.sample === true,
    ...(typeof body.runnerUp === 'string' ? { runnerUp: body.runnerUp } : {}),
  }
}
