// The token checker's data: CoinGecko onchain answers (through our backend) turned into what the screen shows,
// and the warning signs read from them. Pure functions, so every rule is tested without a phone.
//   /coingecko/search    -> /onchain/search/pools (pools, with their base tokens included)
//   /coingecko/token     -> /onchain/networks/solana/tokens/{address}?include=top_pools
//   /coingecko/tokeninfo -> /onchain/networks/solana/tokens/{address}/info
//   /coingecko/chart       -> /onchain/networks/solana/pools/{pool}/ohlcv/hour (4 h candles, 7 days, in this token)
//   /coingecko/holders     -> /onchain/networks/solana/tokens/{address}/top_holders (Analyst plan and above)
//   /coingecko/holderchart -> /onchain/networks/solana/tokens/{address}/holders_chart?days=30 (Analyst and above)
// Field names: https://docs.coingecko.com/reference/search-pools.md, token-data-contract-address.md,
// token-info-contract-address.md (read 2026-12-18). A missing or unreadable field is null and the screen says
// "not reported"; nothing is filled in.

export type TokenHit = {
  address: string
  // CoinGecko's coin id when the token is listed on CoinGecko itself, not only seen in a pool.
  coingeckoId: string | null
  // The sum of the pools this search answer lists for the token: never more than its real total (adversary r9).
  liquidityUsd: number | null
  name: string
  symbol: string
}

export type Pool = {
  address: string
  // Counted for this token: in a pool where it is the quote token, buying the base token is selling this one.
  buyers24h: number | null
  // The pool's own 24 h price move, kept only when this token is the pool's base token (the move is the base token's).
  change24h: number | null
  createdAt: string | null
  name: string
  reserveUsd: number | null
  sellers24h: number | null
  volume24h: number | null
}

export type TokenInfo = {
  bondingCurve: boolean | null
  // It had a launchpad and left it for open pools.
  graduated: boolean
  // CoinGecko's coin id as this answer gives it; another answer on the same screen may disagree (adversary r13).
  coingeckoId: string | null
  freezeAuthority: 'yes' | 'no' | null
  gtScore: number | null
  gtVerified: boolean | null
  holders: {
    count: number | null
    top10Pct: number | null
    updatedAt: string | null
    // The fewest wallets the shares need: 41 if wallets past the 40th hold some, 21 if wallets 21-40 do, 11 if
    // wallets past the 10th do. Undefined or null when the shares say nothing about it.
    walletsAtLeast?: number | null
  } | null
  honeypot: 'yes' | 'no' | null
  mintAuthority: 'yes' | 'no' | null
}

export type TokenMarket = {
  address: string
  change24h: number | null
  coingeckoId: string | null
  fdvUsd: number | null
  liquidityUsd: number | null
  marketCapUsd: number | null
  name: string
  pools: Pool[]
  priceUsd: number | null
  symbol: string
  volume24h: number | null
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
// CoinGecko sends some names HTML-escaped ("Trump Media &amp; Technology"); a person reads the character (adversary r14).
const ENTITIES: Record<string, string> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' }
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|amp|apos|gt|lt|quot);/gi, (all, e: string) => {
    const k = e.toLowerCase()
    if (k in ENTITIES) return ENTITIES[k]
    const n = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)
    return n > 0x1f && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all
  })
const label = (v: unknown): string | null => {
  const t = str(v)
  return t === null ? null : str(unescape(t))
}
// CoinGecko sends most numbers as decimal strings.
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
// No dollar figure of one token reaches a quadrillion (about ten times all the money in the world): a bigger one is a
// broken answer, shown as missing, never as "$1e+21B" (adversary r8).
const MAX_USD = 1e15
const money = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 && n < MAX_USD ? n : null
}
// No count of wallets or traders reaches ten billion (more than every person alive): a bigger one is a broken answer.
const MAX_COUNT = 1e10
const count = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 && n < MAX_COUNT && Number.isInteger(n) ? n : null
}
// A 24 h move above 10,000,000% (100,000 times the price) is a broken answer, never printed in exponent form (r9).
const MAX_MOVE_PCT = 1e7
const move = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n <= MAX_MOVE_PCT ? n : null
}
const date = (v: unknown): string | null => {
  const s = str(v)
  return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null
}
// No Solana pool opened before mainnet beta (16 March 2020): an earlier date is a placeholder, not an age (adversary r3).
const SOLANA_START = Date.parse('2020-03-16T00:00:00Z')
const poolDate = (v: unknown): string | null => {
  const d = date(v)
  return d && Date.parse(d) >= SOLANA_START ? d : null
}
const yesNo = (v: unknown): 'yes' | 'no' | null => (v === 'yes' || v === 'no' ? v : null)
// "solana_<address>" -> "<address>"
const idAddress = (v: unknown): string | null => {
  const s = str(v)
  return s && s.startsWith('solana_') ? s.slice('solana_'.length) : null
}

function shapeError(what: string): Error {
  return new Error(`The ${what} from the server were not in the expected shape.`)
}

// Search: each distinct base token once, with the most liquid pool it had in the results.
export function parseSearch(body: unknown): TokenHit[] {
  const root = obj(body)
  if (!root || !Array.isArray(root.data)) throw shapeError('search results')
  const tokens = new Map<string, { coingeckoId: string | null; name: string; symbol: string }>()
  for (const t of arr(root.included)) {
    const a = obj(obj(t)?.attributes)
    const address = str(a?.address)
    const symbol = label(a?.symbol)
    if (obj(t)?.type === 'token' && address && symbol)
      tokens.set(address, { coingeckoId: str(a?.coingecko_coin_id), name: label(a?.name) ?? symbol, symbol })
  }
  const out = new Map<string, TokenHit>()
  for (const p of root.data) {
    const base = idAddress(obj(obj(obj(obj(p)?.relationships)?.base_token)?.data)?.id)
    const t = base ? tokens.get(base) : undefined
    if (!base || !t) continue
    const reserve = money(obj(obj(p)?.attributes)?.reserve_in_usd)
    const seen = out.get(base)
    if (!seen) out.set(base, { address: base, liquidityUsd: reserve, ...t })
    else if (reserve !== null) seen.liquidityUsd = (seen.liquidityUsd ?? 0) + reserve
  }
  return [...out.values()].sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1))
}

export function parseMarket(body: unknown, address: string): TokenMarket {
  const data = obj(obj(body)?.data)
  const a = obj(data?.attributes)
  if (!a || str(a.address) !== address) throw shapeError('token details')
  const symbol = label(a.symbol) ?? '?'
  const pools: Pool[] = []
  // What the pools that name this token as a side hold and trade together; the totals cannot be less (adversary r12).
  let listed = 0
  let traded = 0
  for (const p of arr(obj(body)?.included)) {
    const po = obj(p)
    const pa = obj(po?.attributes)
    const poolAddress = str(pa?.address)
    if (po?.type !== 'pool' || !pa || !poolAddress) continue
    const day = obj(obj(pa.transactions)?.h24)
    const rel = obj(po.relationships)
    const isBase = idAddress(obj(obj(rel?.base_token)?.data)?.id) === address
    const isQuote = idAddress(obj(obj(rel?.quote_token)?.data)?.id) === address
    const change = isBase ? move(obj(pa.price_change_percentage)?.h24) : null
    // Buyers and sellers are of the base token. For the quote token they swap; for neither they say nothing.
    // Every buyer bought at least once and every seller sold at least once: more buyers than buys, or sellers than
    // sells, is contradictory, so neither count is reported (adversary r13).
    const over = (people: unknown, trades: unknown) => {
      const n = count(people)
      const t = count(trades)
      return n !== null && t !== null && n > t
    }
    // Every buyer and every seller is one of the wallets that traded, so fewer unique traders than the larger of the
    // two counts is contradictory too (adversary r23).
    const traders = count(day?.unique_traders)
    const most = Math.max(count(day?.buyers) ?? 0, count(day?.sellers) ?? 0)
    // The mirror cases: trades with nobody making them, or more traders than buyers and sellers together, since a
    // wallet is counted once (adversary r25).
    const nobody = (people: unknown, trades: unknown) => count(people) === 0 && (count(trades) ?? 0) > 0
    const b = count(day?.buyers)
    const s = count(day?.sellers)
    const clash =
      over(day?.buyers, day?.buys) ||
      over(day?.sellers, day?.sells) ||
      nobody(day?.buyers, day?.buys) ||
      nobody(day?.sellers, day?.sells) ||
      (traders !== null && (traders < most || (b !== null && s !== null && traders > b + s)))
    const buyers = clash ? null : isBase ? count(day?.buyers) : isQuote ? count(day?.sellers) : null
    const sellers = clash ? null : isBase ? count(day?.sellers) : isQuote ? count(day?.buyers) : null
    if (isBase || isQuote) {
      listed += money(pa.reserve_in_usd) ?? 0
      traded += money(obj(pa.volume_usd)?.h24) ?? 0
    }
    pools.push({
      address: poolAddress,
      buyers24h: buyers,
      // -100% means a price of zero: beside a price above zero it is contradictory, so not reported (adversary r6).
      change24h: change !== null && change > -100 ? change : null,
      createdAt: poolDate(pa.pool_created_at),
      name: label(pa.name) ?? poolAddress,
      reserveUsd: money(pa.reserve_in_usd),
      sellers24h: sellers,
      volume24h: money(obj(pa.volume_usd)?.h24),
    })
  }
  pools.sort((x, y) => (y.reserveUsd ?? -1) - (x.reserveUsd ?? -1))
  // A price is a dollar figure too: a quadrillion or more is broken, not printed (adversary r9).
  const price = money(a.price_usd)
  // All pools together cannot hold less than the pools listed under them: a total under their sum (1% allowed for the
  // two being read at different moments) is contradictory, so it is not reported (adversary r5, r12).
  const total = money(a.total_reserve_in_usd)
  // The same for trading (adversary r7, r12).
  const volume = money(obj(a.volume_usd)?.h24)
  // A market cap above the fully diluted value cannot both be right (fully diluted counts every token that can
  // exist), and which one is wrong is not known, so neither is shown (adversary r7).
  const cap = money(a.market_cap_usd)
  const fdv = money(a.fdv_usd)
  const clash = cap !== null && fdv !== null && cap > fdv * 1.01
  return {
    address,
    // The biggest pool's move only: a small pool's move is not the token's (adversary r16).
    change24h: pools[0]?.change24h ?? null,
    coingeckoId: str(a.coingecko_coin_id),
    fdvUsd: clash ? null : fdv,
    liquidityUsd: total !== null && total < listed * 0.99 ? null : total,
    marketCapUsd: clash ? null : cap,
    name: label(a.name) ?? symbol,
    pools,
    priceUsd: price !== null && price > 0 ? price : null,
    symbol,
    volume24h: volume !== null && volume < traded * 0.99 ? null : volume,
  }
}

export function parseInfo(body: unknown, address: string): TokenInfo {
  const a = obj(obj(obj(body)?.data)?.attributes)
  if (!a || str(a.address) !== address) throw shapeError('token safety details')
  const h = obj(a.holders)
  const split = obj(h?.distribution_percentage)
  const top10 = num(split?.top_10)
  const next10 = num(split?.['11_20'])
  const next20 = num(split?.['21_40'])
  const rest = num(split?.rest)
  // The buckets must fit together: each between 0 and 100, the next ten wallets holding no more than the top ten,
  // the twenty after them no more than twice the next ten, and all of them about the whole supply. Otherwise the
  // top-10 share is contradictory, so it is not reported (adversary r13). 1 point is allowed for rounding.
  const parts = [top10, next10, next20, rest].filter((x) => x !== null)
  const sum = parts.reduce((n, x) => n + x, 0)
  const fits =
    parts.every((x) => x >= 0 && x <= 100) &&
    (top10 === null || next10 === null || next10 <= top10 + 0.01) &&
    (next10 === null || next20 === null || next20 <= 2 * next10 + 0.01) &&
    sum <= 101 &&
    (parts.length < 4 || sum >= 99)
  // A share above rounding dust in a bucket means that many wallets exist (adversary r23).
  const holds = (x: number | null) => x !== null && x > 0.01
  const walletsAtLeast = holds(rest)
    ? 41
    : holds(next20)
      ? 21
      : holds(next10) || (top10 !== null && top10 < 99)
        ? 11
        : null
  const launch = obj(a.launchpad_details)
  const score = num(a.gt_score)
  return {
    bondingCurve: launch ? (typeof launch.completed === 'boolean' ? !launch.completed : null) : false,
    coingeckoId: str(a.coingecko_coin_id),
    graduated: launch?.completed === true,
    freezeAuthority: yesNo(a.freeze_authority),
    gtScore: score !== null && score >= 0 && score <= 100 ? score : null,
    gtVerified: typeof a.gt_verified === 'boolean' ? a.gt_verified : null,
    holders: h
      ? {
          count: count(h.count),
          top10Pct: top10 !== null && fits ? top10 : null,
          updatedAt: date(h.last_updated),
          walletsAtLeast: fits ? walletsAtLeast : null,
        }
      : null,
    honeypot: yesNo(a.is_honeypot),
    mintAuthority: yesNo(a.mint_authority),
  }
}

// Sol Brief's lines for a warning sign. Plain numbers, so the screen can say what each one means.
export const RULES = {
  // Top 10 wallets holding at least this share of the supply (CoinGecko counts exchanges and treasuries too).
  concentratedPct: 50,
  // Under this in all pools together, a sale moves the price a lot.
  thinLiquidityUsd: 50_000,
  // The oldest pool in the token's top pools is younger than this.
  youngDays: 7,
  // Sellers outnumber buyers by this much in the top pool over 24 h, with at least `minTraders` sellers.
  sellerRatio: 1.5,
  minTraders: 20,
} as const

export type Check = { detail: string; title: string; tone: 'bad' | 'good' | 'unknown' }

// The unit is picked after rounding, so $999,999 is $1.00M, not $1000.0K; under $1,000 it shows cents, so $0.40 is
// not $0 (adversary r4), and dust under half a cent is "<$0.01" (it can start a sentence), never "$0.00" (adversary r19).
export const usd = (n: number): string => {
  if (n > 0 && n < 0.005) return '<$0.01'
  if (n >= 999_995_000_000) return `$${(n / 1e12).toFixed(2)}T`
  if (n >= 999_995_000) return `$${(n / 1e9).toFixed(2)}B`
  if (n >= 999_950) return `$${(n / 1e6).toFixed(2)}M`
  if (n >= 999.995) return `$${(n / 1e3).toFixed(1)}K`
  return `$${n.toFixed(2)}`
}

const DAY = 86_400_000

// A dollar figure for "at least": rounded down, so $12,360 is "$12.3K", never "$12.4K" (adversary r15).
// 12 significant digits first, so a binary error never takes it a step lower: 1.13 * 100 is 112.99999999999999,
// and $1,130,000 is "$1.13M", not "$1.12M" (adversary r25).
const down = (x: number, d: number) => (Math.floor(Number((x * 10 ** d).toPrecision(12))) / 10 ** d).toFixed(d)
export const usdAtLeast = (n: number): string => {
  if (n >= 1e12) return `$${down(n / 1e12, 2)}T`
  if (n >= 1e9) return `$${down(n / 1e9, 2)}B`
  if (n >= 1e6) return `$${down(n / 1e6, 2)}M`
  if (n >= 1e3) return `$${down(n / 1e3, 1)}K`
  return `$${down(n, 2)}`
}

// A dollar figure under a line, never printed as the line: $49,996 would round to "$50.0K", so it is "$49,996"
// (adversary r9).
const under = (n: number, line: number): string =>
  usd(n) !== usd(line) ? usd(n) : `$${String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

// Every sign, in a fixed order: each says what was found, or that CoinGecko did not report it.
// `info` null means the safety details are missing (not found, failed or not loaded): each of their checks is then
// listed as not reported, never left out. `copy` is the look-alike check (lookalike below), when it has been made.
// `listedTop10` is the share the top-holders list on the same screen adds up to (null when it is not loaded or not
// on the plan): when it is more than the summary's top-10 share, the two answers disagree (adversary r5).
export function checks(
  m: TokenMarket,
  info: TokenInfo | null,
  now: number,
  copy?: Check,
  listedTop10: number | null = null,
  listedWallets: number | null = null,
): Check[] {
  const out: Check[] = []
  const missing = (title: string): Check => ({ detail: 'CoinGecko did not report this.', title, tone: 'unknown' })

  if (!info)
    out.push(
      missing('Mint authority'),
      missing('Freeze authority'),
      missing('Honeypot check'),
      missing('Holder concentration'),
    )
  if (info) {
    out.push(
      info.mintAuthority === 'yes'
        ? {
            detail: 'Someone can still create more of this token, which would dilute what you hold.',
            title: 'More can be minted',
            tone: 'bad',
          }
        : info.mintAuthority === 'no'
          ? { detail: 'Mint authority is off: the supply cannot grow.', title: 'No one can mint more', tone: 'good' }
          : missing('Mint authority'),
    )
    out.push(
      info.freezeAuthority === 'yes'
        ? {
            detail: 'Someone can freeze holders’ tokens so they cannot be moved or sold.',
            title: 'Tokens can be frozen',
            tone: 'bad',
          }
        : info.freezeAuthority === 'no'
          ? {
              detail: 'Freeze authority is off: no one can lock your tokens.',
              title: 'No one can freeze it',
              tone: 'good',
            }
          : missing('Freeze authority'),
    )
    if (info.honeypot === 'yes')
      out.push({
        detail: 'CoinGecko flags it as a honeypot: you may be able to buy but not sell.',
        title: 'Flagged as a honeypot',
        tone: 'bad',
      })
    else if (info.honeypot === 'no')
      out.push({ detail: 'CoinGecko’s honeypot check found nothing.', title: 'Not a honeypot', tone: 'good' })
    else out.push(missing('Honeypot check'))
    const top10 = info.holders?.top10Pct ?? null
    const holderCount = info.holders?.count ?? null
    out.push(
      // A share with no holder count, or with no holders at all, is not data to pass (adversary r2).
      top10 === null ||
        holderCount === null ||
        holderCount < 1 ||
        (holderCount > 10 && top10 < 1000 / holderCount - 0.05) ||
        // Fewer holders than the shares need: 25 holders beside a share held past the 40th wallet (adversary r23).
        holderCount < (info.holders?.walletsAtLeast ?? 0)
        ? missing('Holder concentration')
        : listedTop10 !== null && listedTop10 > top10 + 1
          ? {
              detail: `CoinGecko’s answers disagree: the largest wallets listed below hold ${listedTop10.toFixed(1)}%, more than the ${top10.toFixed(1)}% it gives for the top 10.`,
              title: 'Holder concentration',
              tone: 'unknown',
            }
          : // The mirror case: ten wallets listed whose shares add up to well under the top-10 share (adversary r24).
            listedTop10 !== null && listedWallets !== null && listedWallets >= 10 && listedTop10 < top10 - 1
            ? {
                detail: `CoinGecko’s answers disagree: the 10 largest wallets listed below hold ${listedTop10.toFixed(1)}%, less than the ${top10.toFixed(1)}% it gives for the top 10.`,
                title: 'Holder concentration',
                tone: 'unknown',
              }
            : holderClash(holderCount, listedWallets)
              ? {
                  detail: `CoinGecko’s answers disagree: ${listedWallets} wallets are listed below, more than the ${holderCount} holders it counts.`,
                  title: 'Holder concentration',
                  tone: 'unknown',
                }
              : holderCount <= 10
                ? // Ten wallets or fewer hold all of it, whatever share the answer gives for its top 10.
                  {
                    detail: `Only ${holderCount} wallet${holderCount === 1 ? '' : 's'} hold${holderCount === 1 ? 's' : ''} it.`,
                    title: 'A few wallets hold all of it',
                    tone: 'bad',
                  }
                : top10 >= RULES.concentratedPct
                  ? {
                      // Never "100.0%" while other wallets hold some: 99.96 prints as 99.9 (adversary r15).
                      detail: `The 10 largest wallets hold ${(top10 < 100 ? Math.min(top10, 99.9) : 100).toFixed(1)}% of the supply (exchanges and treasuries count too).`,
                      title: 'A few wallets hold most of it',
                      tone: 'bad',
                    }
                  : {
                      // Rounded down: a share under the line never prints as the line itself, 49.96 as "50.0%" (adversary r9).
                      detail: `The 10 largest wallets hold ${(Math.floor(top10 * 10) / 10).toFixed(1)}% of the supply.`,
                      title: 'Holdings are spread out',
                      tone: 'good',
                    },
    )
    // A launchpad block whose state cannot be read is said, not passed over (adversary r3).
    if (info.bondingCurve === null) out.push(missing('Launchpad state'))
    else if (info.bondingCurve)
      out.push({
        detail: 'It has not graduated from its launchpad yet, so it trades on a bonding curve, not an open pool.',
        title: 'Still on a launchpad',
        tone: 'bad',
      })
    // A graduated token says so, so it is not mistaken for one that never had a launchpad (adversary r16).
    else if (info.graduated)
      out.push({
        detail: 'It started on a launchpad and has graduated: it trades in open pools now.',
        title: 'Graduated from its launchpad',
        tone: 'good',
      })
  }

  const liq = m.liquidityUsd
  out.push(
    liq === null
      ? missing('Liquidity')
      : liq < RULES.thinLiquidityUsd
        ? {
            detail: `${under(liq, RULES.thinLiquidityUsd)} of it sits in all its pools together, so a sale can move the price a lot.`,
            title: 'Thin liquidity',
            tone: 'bad',
          }
        : { detail: `${usd(liq)} of it sits in its pools.`, title: 'Deep enough liquidity', tone: 'good' },
  )

  const born = m.pools
    .map((p) => (p.createdAt ? Date.parse(p.createdAt) : NaN))
    .filter((t) => !Number.isNaN(t) && t <= now)
  // A pool whose opening date is missing or impossible may be the oldest: young pools alone then say nothing about the
  // token's age, and old ones only that it is at least that old (adversary r14).
  const partial = born.length < m.pools.length
  const oldest = born.length ? Math.floor((now - Math.min(...born)) / DAY) : null
  if (oldest !== null && partial && oldest < RULES.youngDays) out.push(missing('Pool age'))
  else if (oldest !== null && partial)
    out.push({ detail: `One of its pools opened ${oldest} days ago.`, title: 'Has some history', tone: 'good' })
  else if (oldest !== null) {
    const days = oldest
    out.push(
      days < RULES.youngDays
        ? {
            detail: `Its oldest pool opened ${days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`}.`,
            title: 'Very new',
            tone: 'bad',
          }
        : { detail: `Its oldest pool opened ${days} days ago.`, title: 'Has some history', tone: 'good' },
    )
  } else out.push(missing('Pool age'))

  const top = m.pools[0]
  if (top && top.buyers24h !== null && top.sellers24h !== null) {
    const { buyers24h: b, sellers24h: s } = top
    out.push(
      b + s < RULES.minTraders
        ? {
            detail: `In its biggest pool over 24 hours: ${b} buyers, ${s} sellers, too few to read anything from.`,
            title: 'Too few buyers and sellers',
            tone: 'unknown',
          }
        : s >= b * RULES.sellerRatio
          ? {
              detail: `In its biggest pool over 24 hours: ${s} sellers, ${b} buyers.`,
              title: 'More sellers than buyers',
              tone: 'bad',
            }
          : {
              detail: `In its biggest pool over 24 hours: ${b} buyers, ${s} sellers.`,
              title: 'No rush to sell',
              tone: 'good',
            },
    )
  } else out.push(missing('Buyers and sellers'))

  if (copy) out.push(copy)
  return out
}

// A character a person can see. Controls, zero-width marks, bidi marks and lone surrogates are not (adversary r11).
export const visibleChar = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0
  return !(
    c < 0x20 ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0xad ||
    (c >= 0x200b && c <= 0x200f) ||
    (c >= 0x202a && c <= 0x202e) ||
    (c >= 0x2060 && c <= 0x206f) ||
    c === 0xfeff ||
    (c >= 0xd800 && c <= 0xdfff) ||
    // The rest of Unicode's default-ignorable characters, drawn as nothing, and the Hangul fillers, drawn as blanks
    // (adversary r18): U+034F, U+061C, U+115F-1160, U+17B4-17B5, U+180B-180F, U+3164, variation selectors, U+FFA0,
    // U+FFF0-FFF8, U+1BCA0-1BCA3, U+1D173-1D17A and the tag characters.
    c === 0x034f ||
    c === 0x061c ||
    (c >= 0x115f && c <= 0x1160) ||
    (c >= 0x17b4 && c <= 0x17b5) ||
    (c >= 0x180b && c <= 0x180f) ||
    c === 0x3164 ||
    (c >= 0xfe00 && c <= 0xfe0f) ||
    c === 0xffa0 ||
    (c >= 0xfff0 && c <= 0xfff8) ||
    (c >= 0x1bca0 && c <= 0x1bca3) ||
    (c >= 0x1d173 && c <= 0x1d17a) ||
    (c >= 0xe0000 && c <= 0xe0fff)
  )
}
// Text as a person sees it: invisible characters dropped, one spelling for each letter (NFC: "é" typed as e plus an
// accent is "é"), spaces trimmed and collapsed (adversary r18).
export const seenText = (s: string) => [...s].filter(visibleChar).join('').normalize('NFC').trim().replace(/\s+/g, ' ')
// A name or symbol as a person reads it: the same rule the search uses, so a copy that differs only by an invisible
// character, another spelling of the same letters, a doubled space or leading $ signs is the same name (adversary
// r12, r18).
export const nameKey = (s: string) =>
  seenText(s)
    .replace(/^[$\s]+/, '')
    .toLowerCase()

// How much more a token of the same name must trade before this one looks like its copy.
export const COPY_RATIO = 10

// Does another token use this one's symbol or name and trade far more? `hits` is a search for the symbol (parseSearch),
// or null when that search could not be made or failed. A token listed on CoinGecko is not called a copy.
// `listedAs` is the coin id another answer about this token gives (the safety details), when it has one.
export function lookalike(m: TokenMarket, hits: TokenHit[] | null, listedAs: string | null = null): Check {
  const title = 'Name copies'
  if (!hits) return { detail: 'We could not search for other tokens with this name.', title, tone: 'unknown' }
  const same = (a: string, b: string) => nameKey(a) !== '' && nameKey(a) === nameKey(b)
  // This token's liquidity is CoinGecko's total for all its pools, the figure the report prints. Not one pool alone
  // (adversary r4), not the sum of the few pools the answer lists (adversary r5), and unknown is never zero.
  const own = m.liquidityUsd
  if (own === null)
    return { detail: 'CoinGecko did not report this token’s liquidity to compare.', title, tone: 'unknown' }
  // The search lists this token too. If it calls it a CoinGecko coin and the token answer does not, the two disagree,
  // so whether it is listed is not known (adversary r12).
  const self = hits.find((h) => h.address === m.address)
  if (!m.coingeckoId && (self?.coingeckoId || listedAs))
    return {
      detail: 'CoinGecko’s answers disagree on whether this token is listed, so it is not compared.',
      title,
      tone: 'unknown',
    }
  const others = hits.filter((h) => h.address !== m.address && (same(h.symbol, m.symbol) || same(h.name, m.name)))
  const bigger = others
    .filter((h) => h.liquidityUsd !== null && h.liquidityUsd >= Math.max(own, 1) * COPY_RATIO)
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0]
  // A same-name token whose liquidity CoinGecko did not report could be the bigger one: unknown, never a pass
  // (adversary r10). A token listed on CoinGecko is still not called a copy.
  const unmeasured = others.find((h) => h.liquidityUsd === null)
  if (!bigger && unmeasured && !m.coingeckoId)
    return {
      detail: `${unmeasured.symbol} (${unmeasured.name}, ${unmeasured.address}) uses the same name, but CoinGecko did not report its liquidity to compare.`,
      title,
      tone: 'unknown',
    }
  if (!bigger && unmeasured)
    return {
      detail: `Another token uses the name ${m.symbol}, but this one is listed on CoinGecko.`,
      title: 'Shares its name with another token',
      tone: 'good',
    }
  if (!bigger)
    return {
      detail: `No token with far more liquidity uses the name ${m.symbol}.`,
      title: 'No bigger token with this name',
      tone: 'good',
    }
  // The whole address, so the right token can be checked from this warning (adversary r8).
  const them = `${bigger.symbol} (${bigger.name}, ${bigger.address})`
  if (m.coingeckoId)
    return {
      detail: `${them} trades far more, but this one is listed on CoinGecko too.`,
      title: 'Shares its name with a bigger token',
      tone: 'good',
    }
  return {
    detail: `${them} has at least ${usdAtLeast(bigger.liquidityUsd!)} across its pools, against ${usd(own)} in all of this one’s pools, and this one is not listed on CoinGecko. Check you have the right address.`,
    title: 'May be a copy of another token',
    tone: 'bad',
  }
}

export type Verdict = { detail: string; title: string; tone: 'bad' | 'clear' | 'unknown' }

// One line on top of the checks. It never says "safe": no warning sign means only that the data shows none today, and
// missing data is never counted as a pass.
export function verdict(cs: Check[]): Verdict {
  const bad = cs.filter((c) => c.tone === 'bad').length
  const unknown = cs.filter((c) => c.tone === 'unknown').length
  if (bad) {
    return {
      detail: 'Read each one below before you buy.',
      title: bad === 1 ? '1 warning sign' : `${bad} warning signs`,
      tone: 'bad',
    }
  }
  if (unknown >= 2 || cs.length - unknown < 3) {
    return {
      detail: `CoinGecko did not report ${unknown} of these checks, so there is too little to go on.`,
      title: 'Not enough data',
      tone: 'unknown',
    }
  }
  // One check missing is not "nothing found": the missing one could be the warning (adversary r1).
  if (unknown === 1) {
    const which = cs.find((c) => c.tone === 'unknown')!.title
    return {
      detail: `CoinGecko did not report one check: ${which}. The rest show no warning sign, which does not make it safe.`,
      title: 'No warning signs, 1 check not reported',
      tone: 'unknown',
    }
  }
  return {
    detail: 'That does not make it safe. It is what CoinGecko’s data shows right now.',
    title: 'No warning signs found',
    tone: 'clear',
  }
}

// ---- Analytics: the last 7 days of price and volume, and who holds the token ----

export type Candle = { close: number; high: number; t: number; volume: number }

// The chart route's 4 h candles, oldest first. The answer must be priced in this token (meta.base is the token asked
// for, because the route sends token=<address>); a candle with an impossible number is dropped.
export function parseChart(body: unknown, address: string): Candle[] {
  const root = obj(body)
  const list = obj(obj(root?.data)?.attributes)?.ohlcv_list
  if (!Array.isArray(list) || str(obj(obj(root?.meta)?.base)?.address) !== address) throw shapeError('price history')
  const out: Candle[] = []
  for (const row of list) {
    const r = arr(row).map(num)
    const [t, open, high, low, close, volume] = r
    if (r.length < 6 || [t, open, high, low, close, volume].some((x) => x === null)) continue
    if (open! <= 0 || low! <= 0 || close! <= 0 || high! < Math.max(open!, close!, low!) || volume! < 0) continue
    // The same limit as every other dollar figure (adversary r9).
    if (high! >= MAX_USD || volume! >= MAX_USD) continue
    out.push({ close: close!, high: high!, t: t! * 1000, volume: volume! })
  }
  return out.sort((a, b) => a.t - b.t).filter((c, i, all) => i === 0 || c.t !== all[i - 1]!.t)
}

export type ChartStats = {
  // Whole days the candles cover, at most 7. A pool opened 3 days ago has 3, and the screen says so (adversary r10).
  days: number
  // Below zero: how far the last close is under the highest price of the 7 days, in percent.
  fromHighPct: number
  high: number
  last: number
  // The last 24 hours' volume against the average day of the 6 before it; null when those had no trading.
  volumeRatio: number | null
  volume24h: number
}

const CANDLES_PER_DAY = 6
const DAY_MS = 86_400_000
const CANDLE_MS = DAY_MS / CANDLES_PER_DAY
// Candles from before the pool opened are not its trading (an empty interval or a padded answer): the week is read
// only from the candle the pool opened in onwards, so a 2-day-old pool is never written up as a week (adversary r21).
export function sincePoolOpened(cs: Candle[], createdAt: string | null): Candle[] {
  const opened = createdAt ? Date.parse(createdAt) : NaN
  return Number.isFinite(opened) ? cs.filter((c) => c.t + CANDLE_MS > opened) : cs
}

// The chart's last close and the token's price, more than 3 times apart: the price moved that much in the last hours
// or one of the two answers is wrong, and either way the chart's "now" is not the price shown at the top
// (adversary r21).
export function chartPriceClash(last: number, priceUsd: number | null): boolean {
  if (priceUsd === null || !(priceUsd > 0) || !(last > 0)) return false
  return Math.max(last / priceUsd, priceUsd / last) > 3
}

// Under two days of candles there is no "week" to compare with.
export const MIN_CANDLES = 2 * CANDLES_PER_DAY

// `now` given: a chart whose newest candle started more than two candles ago is not this week's, so there is no "now"
// or "last 24 hours" to read from it (adversary r15).
// `createdAt` given: a pool that opened less than a week before the chart's end covers only the whole days since it
// opened, even when its candles reach back a full week (adversary r24).
export function chartStats(cs: Candle[], now?: number, createdAt?: string | null): ChartStats | null {
  if (cs.length < MIN_CANDLES) return null
  if (now !== undefined && now - cs[cs.length - 1]!.t > 2 * CANDLE_MS) return null
  // Empty intervals come back as flat candles with no volume: a week of them is no trading to read (adversary r4).
  if (!cs.some((c) => c.volume > 0)) return null
  const high = Math.max(...cs.map((c) => c.high))
  const last = cs[cs.length - 1]!.close
  // By time, not by count: a candle parseChart dropped must not pull an older one into "the last 24 hours" (adversary r2).
  const lastT = cs[cs.length - 1]!.t
  const cut = lastT - DAY_MS
  const recent = cs.filter((c) => c.t > cut)
  const before = cs.filter((c) => c.t <= cut)
  const volume24h = recent.reduce((s, c) => s + c.volume, 0)
  // The earlier candles start at before[0].t and run up to the first candle of the last day (cut + one candle).
  const beforeDays = before.length ? (cut + CANDLE_MS - before[0]!.t) / DAY_MS : 0
  const perDay = beforeDays >= 1 ? before.reduce((s, c) => s + c.volume, 0) / beforeDays : 0
  // By time, like the last day: from the first candle's start to the last candle's end. The small allowance keeps a
  // full week whose newest 4 hours are still open at 7.
  const opened = createdAt ? Date.parse(createdAt) : NaN
  // To the real clock when it is known: the newest candle may still be open, so its end can be hours ahead, and
  // the pool-age check counts to now (adversary r27).
  const end = now !== undefined ? Math.min(now, lastT + CANDLE_MS) : lastT + CANDLE_MS
  const age = Number.isFinite(opened) ? Math.floor((end - opened) / DAY_MS) : 7
  const days = Math.min(7, age, Math.floor((lastT + CANDLE_MS - cs[0]!.t) / DAY_MS + 1 / CANDLES_PER_DAY))
  // Under two whole days there is no day before the last to compare with, so no week to show (adversary r26).
  if (days < 2) return null
  return {
    days,
    fromHighPct: ((last - high) / high) * 100,
    high,
    last,
    volumeRatio: perDay > 0 ? volume24h / perDay : null,
    volume24h,
  }
}

// How many different wallets the top-holders list names.
export function listedWalletCount(holders: Holder[]): number {
  return new Set(holders.map((h) => h.address)).size
}

// The holder count is fewer than the wallets listed on the same screen: the two answers disagree (adversary r15).
export function holderClash(count: number | null, listedWallets: number | null): boolean {
  return count !== null && listedWallets !== null && listedWallets > count
}

// What the first 10 listed holders hold together, or null when any of them has no share: the sum of some of them
// is not what the ten hold (adversary r27).
export function listedShare(holders: Holder[]): number | null {
  const pcts = holders.slice(0, 10).map((h) => h.pct)
  if (!pcts.length || pcts.some((p) => p === null)) return null
  return (pcts as number[]).reduce((a, b) => a + b, 0)
}

// A holder's share of the supply, never rounded to nothing or to all of it (adversary r10).
export function share(p: number): string {
  if (p > 0 && p < 0.01) return 'under 0.01%'
  if (p < 100 && p > 99.99) return 'over 99.99%'
  return `${p.toFixed(2)}%`
}

export type Holder = { address: string; label: string | null; pct: number | null; valueUsd: number | null }

// Top holders, largest first. The answer's id must name this token.
export function parseHolders(body: unknown, address: string): { holders: Holder[]; updatedAt: string | null } {
  const data = obj(obj(body)?.data)
  const a = obj(data?.attributes)
  if (!a || !Array.isArray(a.holders) || idAddress(data?.id) !== address) throw shapeError('top holders')
  const holders: Holder[] = []
  for (const h of a.holders) {
    const o = obj(h)
    const who = str(o?.address)
    if (!who) continue
    const pct = num(o?.percentage)
    const value = money(o?.value)
    holders.push({
      address: who,
      label: str(o?.label),
      pct: pct !== null && pct >= 0 && pct <= 100 ? pct : null,
      valueUsd: value !== null && value >= 0 ? value : null,
    })
  }
  // Wallets cannot hold more than the whole supply between them: shares adding up to over 100% contradict each other,
  // so none of them is shown (adversary r7). Half a point is allowed for rounding.
  const sum = holders.reduce((s, h) => s + (h.pct ?? 0), 0)
  return {
    holders: sum > 100.5 ? holders.map((h) => ({ ...h, pct: null })) : holders,
    updatedAt: date(a.last_updated_at),
  }
}

export type HolderPoint = { count: number; t: number }

// Holder counts over time, oldest first. meta.token must be this token.
export function parseHolderChart(body: unknown, address: string): HolderPoint[] {
  const root = obj(body)
  const list = obj(obj(root?.data)?.attributes)?.token_holders_list
  if (!Array.isArray(list) || str(obj(obj(root?.meta)?.token)?.address) !== address) throw shapeError('holder history')
  const out: HolderPoint[] = []
  for (const row of list) {
    const [when, n] = arr(row)
    const t = date(when)
    const c = count(n)
    if (t !== null && c !== null) out.push({ count: c, t: Date.parse(t) })
  }
  return out.sort((a, b) => a.t - b.t).filter((p, i, all) => i === 0 || p.t !== all[i - 1]!.t)
}

// First and last count of the history, and the change between them; null with fewer than two points.
// Why a holder history is not shown as the trend now, or null when it can be: its newest day is more than 2 days
// before the answer arrived, or its newest count is more than 1.5 times off the count in the token's details
// (adversary r16).
export function holderHistoryProblem(ps: HolderPoint[], at: number, count: number | null): string | null {
  const last = ps[ps.length - 1]
  if (!last) return null
  const age = Math.floor((at - last.t) / DAY)
  if (age > 2) return `CoinGecko’s holder history for this token ends ${age} days ago, so no trend is shown.`
  // A day of no holders is a snapshot CoinGecko did not fill, not a token everyone sold: a traded token always has
  // holders, and the details' own count under 1 is likewise not reported (adversary r22).
  if (!(last.count >= 1))
    return 'CoinGecko’s holder history ends on a day with no holders counted, so no trend is shown.'
  // The same unfilled snapshot earlier on would be drawn as a drop to 0 or read as "from 0" (adversary r23).
  if (ps.some((p) => !(p.count >= 1)))
    return 'CoinGecko’s holder history has a day with no holders counted, so no trend is shown.'
  if (count !== null && count > 0 && last.count > 0 && Math.max(count / last.count, last.count / count) > 1.5)
    return 'CoinGecko’s holder history does not match its holder count for this token, so no trend is shown.'
  return null
}

export function holderTrend(ps: HolderPoint[]): { days: number; from: number; pct: number | null; to: number } | null {
  if (ps.length < 2) return null
  const first = ps[0]!
  const last = ps[ps.length - 1]!
  return {
    days: Math.max(1, Math.round((last.t - first.t) / DAY)),
    from: first.count,
    pct: first.count > 0 ? ((last.count - first.count) / first.count) * 100 : null,
    to: last.count,
  }
}
