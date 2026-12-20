import type { BriefEvent } from './brief-types.ts'
import { httpsLink } from './https-link.ts'

// Turns a ranked event into what a card and the event page print. Pure, so it is tested on node.
// No Intl: number and date formatting are done by hand so the result is the same on Hermes and node.

export const PACKAGE_NAMES: Record<string, string> = {
  '@coral-xyz/anchor': 'Anchor',
  '@solana-mobile/mobile-wallet-adapter-protocol': 'Mobile Wallet Adapter',
  '@solana/kit': 'Solana Kit',
  '@solana/spl-token': 'SPL Token',
  '@solana/web3.js': 'web3.js',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const pad = (n: number) => String(n).padStart(2, '0')

function groups(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

// Every formatter below writes digits out: never exponent text (1e+21, 2.1e-7), never a bare dot.
// Values beyond the bands read "over 999T" / "under 0.000000000001" instead of a wrong-looking number.

// 1.2M, 15K, 940: one decimal, trailing .0 dropped. A band starts where rounding would reach it, so
// 999,960 is 1M, not 1000K.
function compact(a: number): string {
  if (a < 1e4) return groups(a)
  // The band is chosen from the rounded figure, so no float just under an edge can read 1000K.
  for (const [unit, suffix] of [
    [1e3, 'K'],
    [1e6, 'M'],
    [1e9, 'B'],
    [1e12, 'T'],
  ] as const) {
    const r = Math.round((a / unit) * 10) / 10
    if (r < 1000) return `${r}${suffix}`
  }
  return 'over 999T'
}

// Two significant digits for a positive value under 1, trailing zeros and a bare dot dropped.
function small(a: number): string {
  if (a < 1e-12) return 'under 0.000000000001'
  const s = a.toFixed(1 - Math.floor(Math.log10(a)))
  if (Number(s) >= 1) return '1'
  return s.replace(/\.?0+$/, '')
}

// An amount as it was given, fractions kept (0.5 SOL is not 1 SOL, 0.00004 is not 0): 1,500 or 0.25.
export function amount(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '\u2212' : ''
  if (!(a > 0)) return '0'
  if (a >= 1e6) return sign + compact(a)
  if (a < 0.0001) return sign + small(a)
  const [i, f] = a.toFixed(4).split('.')
  const frac = (f ?? '').replace(/0+$/, '')
  return `${sign}${groups(Number(i))}${frac ? `.${frac}` : ''}`
}

// "$5", or "over $999T" / "under $0.000000000001" when the value is beyond the bands.
const dollar = (s: string) => s.replace(/^(over |under )?/, (w) => `${w}$`)

// $1.2M, $15K, $940, $0.42; a real zero is $0.
export function usd(n: number): string {
  const a = Math.abs(n)
  if (!(a > 0)) return '$0'
  return dollar(a >= 1 ? compact(a) : small(a))
}

// A price: $0.92, $142.50, $0.000021, $1.2M
export function price(n: number): string {
  if (!(n > 0)) return '$0'
  if (n >= 1e6) return dollar(compact(n))
  if (n >= 1000) return `$${groups(n)}`
  if (n >= 1) {
    const s = n.toFixed(2)
    return Number(s) >= 1000 ? `$${groups(Number(s))}` : `$${s}`
  }
  const s = small(n)
  return s === '1' ? '$1.00' : dollar(s)
}

// +18%, −9.4% (a real minus sign); a move that rounds to nothing is 0%.
export function pct(n: number): string {
  const r = Math.round(Math.abs(n) * 10) / 10
  if (r === 0) return '0%'
  return `${n < 0 ? '\u2212' : '+'}${r < 1e4 ? r : compact(r)}%`
}

export function observedLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

// Rounded exactly as the backend's hours() rounds (backend/src/ranker.ts), so this chip and the reason
// "It closes in N hours." on the same card always agree (adversary sc4).
function span(h: number): string {
  if (h < 1) return 'under an hour'
  if (h < 48) {
    const n = Math.round(h)
    return `${n} ${n === 1 ? 'hour' : 'hours'}`
  }
  const days = Math.round(h / 24)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}
export function timeLeft(deadline: string, now: Date): string | undefined {
  const ms = new Date(deadline).getTime() - now.getTime()
  if (Number.isNaN(ms)) return undefined
  if (ms <= 0) return 'Closed'
  const s = span(ms / 3_600_000)
  return `${s[0]!.toUpperCase()}${s.slice(1)} left`
}

// The ranker's deadline reason (backend/src/ranker.ts, opportunity branch). A brief's reasons were written at the
// brief's read. When the page shows the event from a newer read (Discover's or the event's own), that reason is
// counted again from the newer read, so it agrees with the countdown above it; it goes when that read has no
// deadline or the deadline has passed. The other reasons are kept as they are (Codex discover r6, 1).
const CLOSES = /^It closes in (under an hour|\d+ (hour|hours|day|days))\.$/
export function recountReasons(reasons: string[], deadline: string | undefined, now: Date): string[] {
  return reasons.flatMap((r) => {
    if (!CLOSES.test(r)) return [r]
    const ms = deadline ? new Date(deadline).getTime() - now.getTime() : Number.NaN
    return Number.isFinite(ms) && ms > 0 ? [`It closes in ${span(ms / 3_600_000)}.`] : []
  })
}

// The backend's runner-up line (backend/src/ranker.ts, rank()) names the push "an alert". GET /brief
// does not know which alerts this phone got, and the push is shown as "Today's one", so each phrase that
// names an alert is said that way (adversary sc3). Any other text is returned unchanged.
const FEED_ONLY: [string, string][] = [
  ['so it was not sent as an alert and stayed in your feed.', "so it was not picked as today's one."],
  ['too old to send as an alert, so it stayed in your feed.', "too old to be today's one."],
  [
    'close enough to your interests for an alert, so it stayed in your feed.',
    "close enough to your interests to be today's one.",
  ],
  ['but only one alert is sent at a time, so it stayed in your feed.', "but only one is picked as today's one."],
]
export function feedOnly(text: string): string {
  let out = text
  for (const [from, to] of FEED_ONLY) out = out.split(from).join(to)
  return out
}

// The "What waited" line as the event page prints it. The backend's last template also repeats the winner's
// own figure ("but JUP's 11.2% fall mattered more to you"); the winner is the page itself, so it is said as
// "today's one". The box then carries one event's data only, the runner-up's, and one credit is enough
// (Codex cgattr r2).
export function waitedLine(text: string): string {
  return feedOnly(text).replace(
    / also qualified, but .+ mattered more to you, so it stayed in your feed\.$/s,
    " also qualified, but today's one mattered more to you, so it stayed in your feed.",
  )
}

// The credit CoinGecko's attribution guide lists for price and onchain data, and where it links.
export const COINGECKO_CREDIT = 'Powered by CoinGecko API'
export const COINGECKO_CREDIT_URL = 'https://www.coingecko.com/en/api/'

export type EventView = {
  kind: string
  title: string
  chips: string[]
  source: string
  details: { label: string; value: string }[]
  link?: { label: string; url: string }
  proof?: { label: string; url: string }
  market: boolean
}

function listingKind(e: BriefEvent): string {
  const t = e.evidence.listingType
  if (e.evidence.source === 'web') return t === 'hackathon' ? 'Hackathon, found on the web' : 'Found on the web'
  return t === 'hackathon' ? 'Hackathon' : t === 'project' ? 'Project' : t === 'bounty' ? 'Bounty' : 'Opportunity'
}

function host(url: string | undefined): string | undefined {
  const m = url ? /^https?:\/\/([^/?#]+)/i.exec(url) : null
  return m?.[1]
}

export function describeEvent(e: BriefEvent, now: Date): EventView {
  const ev = e.evidence
  const token = e.subject.token ?? 'A token'
  const details: { label: string; value: string }[] = []
  const chips: string[] = []
  const observed = observedLabel(e.observedAt)
  const sourceOf = () =>
    ev.source === 'coingecko'
      ? COINGECKO_CREDIT
      : ev.source === 'superteam'
        ? 'Source: Superteam Earn'
        : ev.source === 'npm'
          ? 'Source: npm'
          : `Found on the web${host(ev.url) ? `: ${host(ev.url)}` : ''}`

  if (e.type === 'price_move') {
    const up = num(ev.pctMove) && ev.pctMove >= 0
    const p = num(ev.pctMove) ? pct(ev.pctMove) : undefined
    const title = !p
      ? `${token} moved`
      : p === '0%'
        ? `${token} barely moved`
        : `${token} is ${up ? 'up' : 'down'} ${p.slice(1)}`
    if (num(ev.pctMove)) chips.push(pct(ev.pctMove))
    if (num(ev.priceUsd)) {
      chips.push(price(ev.priceUsd))
      details.push({ label: `${token} price`, value: price(ev.priceUsd) })
    }
    if (num(ev.pctMove)) details.push({ label: 'Move', value: pct(ev.pctMove) })
    details.push({ label: 'Observed', value: observed })
    return {
      chips,
      details,
      kind: 'Price move',
      market: true,
      source: sourceOf(),
      title,
      ...(ev.url ? { link: { label: `Open ${token} on CoinGecko`, url: ev.url } } : {}),
    }
  }

  if (e.type === 'liquidity_withdrawal') {
    const amount = num(ev.amountUsd) ? usd(ev.amountUsd) : undefined
    if (amount) chips.push(`${amount} in one withdrawal`)
    if (amount) details.push({ label: 'Withdrawn', value: `${amount}, one transaction` })
    if (e.subject.pool) details.push({ label: 'Pool', value: short(e.subject.pool) })
    if (ev.txSignature) details.push({ label: 'Transaction', value: short(ev.txSignature) })
    details.push({ label: 'Observed', value: observed })
    // Only a real Solana signature (base58, 64 to 88 characters) gets a Solscan proof (adversary sc4).
    const proof =
      ev.txSignature && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(ev.txSignature)
        ? { label: 'View the withdrawal on Solscan', url: `https://solscan.io/tx/${ev.txSignature}` }
        : undefined
    return {
      chips,
      details,
      kind: 'Liquidity',
      market: true,
      source: sourceOf(),
      title: amount ? `${amount} pulled from a ${token} pool` : `Liquidity pulled from a ${token} pool`,
      ...(proof ? { proof } : {}),
    }
  }

  if (e.type === 'sdk_major') {
    const pkg = e.subject.pkg ?? 'A package'
    const name = Object.hasOwn(PACKAGE_NAMES, pkg) ? PACKAGE_NAMES[pkg]! : pkg
    const version = ev.version ?? (num(ev.major) ? `${ev.major}.0.0` : undefined)
    // npm's publish time of the exact version we saw: then the card names that version and its real date. Without
    // it, the time we noticed the major is labelled as such, never as its release (Codex discover r1 F2).
    const published = ev.version && ev.publishedAt ? new Date(ev.publishedAt) : null
    const dated = published !== null && !Number.isNaN(published.getTime())
    if (dated) {
      const sameYear = published.getUTCFullYear() === now.getUTCFullYear()
      chips.push(
        `Released ${published.getUTCDate()} ${MONTHS[published.getUTCMonth()]}${sameYear ? '' : ` ${published.getUTCFullYear()}`}`,
      )
    }
    if (version) chips.push(`${version} on npm`)
    details.push({ label: 'Package', value: pkg })
    if (version) details.push({ label: 'New version', value: version })
    details.push(
      dated ? { label: 'Released', value: observedLabel(ev.publishedAt!) } : { label: 'Noticed', value: observed },
    )
    return {
      chips,
      details,
      kind: 'SDK release',
      market: false,
      source: sourceOf(),
      title: dated ? `${name} ${ev.version}` : num(ev.major) ? `${name} ${ev.major}.0 is out` : `New ${name} release`,
      ...(ev.url ? { link: { label: 'Read the release notes', url: ev.url } } : {}),
    }
  }

  // opportunity
  const reward =
    num(ev.rewardAmount) && ev.rewardAmount > 0
      ? `${amount(ev.rewardAmount)}${ev.rewardToken ? ` ${ev.rewardToken}` : ''}`
      : undefined
  if (reward) chips.push(reward)
  const left = e.deadline ? timeLeft(e.deadline, now) : undefined
  if (left) chips.push(left)
  const regions = e.requirements?.region ?? []
  // A region says where a listing is posted, not who may apply (Codex screens r1 F2): eligibility is its own row.
  if (regions.length === 1) chips.push(`Region: ${regions[0]}`)
  if (reward) details.push({ label: 'Reward', value: reward })
  if (e.deadline) details.push({ label: 'Deadline', value: observedLabel(e.deadline) })
  if (ev.deadlineQuote) details.push({ label: 'The listing says', value: `"${ev.deadlineQuote}"` })
  if (regions.length) details.push({ label: 'Region', value: regions.join(', ') })
  if (e.requirements?.skills?.length) details.push({ label: 'Skills', value: e.requirements.skills.join(', ') })
  if (ev.sponsor) details.push({ label: 'Posted by', value: ev.sponsor })
  if (e.requirements?.eligibility) details.push({ label: 'Who can apply', value: e.requirements.eligibility })
  const where = ev.source === 'superteam' ? 'Superteam Earn' : host(ev.url)
  return {
    chips,
    details,
    kind: listingKind(e),
    market: false,
    source: sourceOf(),
    title: ev.title?.trim() || 'Untitled listing',
    // Only a link a browser can open becomes a button (Codex discover r5, 1).
    ...(ev.url && where && httpsLink(ev.url) ? { link: { label: `Open on ${where}`, url: ev.url } } : {}),
  }
}

function short(s: string): string {
  return s.length > 12 ? `${s.slice(0, 4)}...${s.slice(-4)}` : s
}
