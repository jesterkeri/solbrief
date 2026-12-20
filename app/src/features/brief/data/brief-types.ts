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
    // When npm published `version`, if it said (the npm collector; Discover lists only releases with one).
    publishedAt?: string
    major?: number
  }
  deadline?: string
  requirements?: { skills?: string[]; region?: string[]; eligibility?: string }
}

export type BriefItem = { event: BriefEvent; reasons: string[]; push: boolean }
export type Brief = { now: string; sample: boolean; push: string | null; runnerUp?: string; items: BriefItem[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const TYPES: readonly string[] = ['price_move', 'liquidity_withdrawal', 'opportunity', 'sdk_major']

const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : undefined)
const defined = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
const SOURCES: readonly string[] = ['coingecko', 'superteam', 'npm', 'web']
const LISTINGS: readonly string[] = ['bounty', 'project', 'hackathon']

// Every field is copied only with the type the screens expect, so a wrong type is dropped, not drawn
// (adversary sc1: a number title or a string skills list crashed the card). Links must be https.
function cleanEvent(e: Record<string, unknown>): BriefEvent {
  const s = e.subject as Record<string, unknown>
  const v = e.evidence as Record<string, unknown>
  const r = isObj(e.requirements) ? e.requirements : undefined
  const url = str(v.url)
  return defined({
    deadline: str(e.deadline),
    evidence: defined({
      amountUsd: fin(v.amountUsd),
      deadlineQuote: str(v.deadlineQuote),
      listingType: LISTINGS.includes(v.listingType as string) ? (v.listingType as 'bounty') : undefined,
      major: fin(v.major),
      pctMove: fin(v.pctMove),
      publishedAt: str(v.publishedAt),
      priceUsd: fin(v.priceUsd),
      rewardAmount: fin(v.rewardAmount),
      rewardToken: str(v.rewardToken),
      source: SOURCES.includes(v.source as string) ? (v.source as 'web') : 'web',
      sponsor: str(v.sponsor),
      superteamChapter: v.superteamChapter === true ? true : undefined,
      title: str(v.title),
      txSignature: str(v.txSignature),
      url: url && url.toLowerCase().startsWith('https://') ? url : undefined,
      version: str(v.version),
    }),
    id: e.id as string,
    observedAt: e.observedAt as string,
    requirements: r
      ? defined({ eligibility: str(r.eligibility), region: strs(r.region), skills: strs(r.skills) })
      : undefined,
    subject: defined({ listingSlug: str(s.listingSlug), pkg: str(s.pkg), pool: str(s.pool), token: str(s.token) }),
    type: e.type as BriefEvent['type'],
  })
}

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
    items.push({ event: cleanEvent(e), push: raw.push === true, reasons })
  }
  const push = typeof body.push === 'string' && items.some((i) => i.event.id === body.push) ? body.push : null
  return {
    // The push flag follows the brief's own `push`, so one response can never show two "Today's one" cards.
    items: items.map((i) => ({ ...i, push: i.event.id === push })),
    now: body.now,
    push,
    sample: body.sample === true,
    ...(typeof body.runnerUp === 'string' ? { runnerUp: body.runnerUp } : {}),
  }
}
