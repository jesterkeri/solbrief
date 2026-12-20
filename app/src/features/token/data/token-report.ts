// The token checker's data: CoinGecko onchain answers (through our backend) turned into what the screen shows,
// and the warning signs read from them. Pure functions, so every rule is tested without a phone.
//   /coingecko/search    -> /onchain/search/pools (one page of pools, with their base and quote tokens included)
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
  // The pools liquidityUsd adds up, by pool id, with the reserve each was counted at: another search answer can list
  // the same pool, read at another time (Codex token r3, 3).
  pools?: Record<string, number | null>
  symbol: string
  // Some pool this answer lists for the token had no reported reserve, so liquidityUsd leaves it out (adversary r32).
  unreported?: boolean
  // The answer gave no name for the token, so `name` is its symbol: not a name to compare (Codex token r5, 1).
  unnamed?: boolean
  // Merged hits only: what the pools of both searches add up to when each listed some the other did not. The two
  // answers can be minutes apart, so this is not one read's figure and never makes a copy warning (Codex token r4, 3).
  joined?: number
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
  // Different wallets that traded in the pool over 24 h: a wallet that bought and sold counts once.
  traders24h: number | null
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
  // The answer names a top pool it then leaves out, so which pool is the biggest is not known (Codex token r2, 3).
  poolsMissing?: boolean
  priceUsd: number | null
  symbol: string
  // The answer gave no name, so `name` is the symbol standing in for it: not a name to compare (Codex token r6, 2).
  unnamed?: boolean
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
// CoinGecko sends most numbers as decimal strings. Only a plain decimal is read: Number() would also read "0x10000" as
// 65,536 or "0b11" as 3, and a broken answer must stay unknown, never become a passing figure (Codex token r1, 3).
const DECIMAL = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && DECIMAL.test(v.trim()) ? Number(v.trim()) : NaN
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

// Search: each distinct token once, with what its pools in the results hold together. A pool's base token is always
// a hit. Its quote token is one too when its name or symbol holds what was searched (`query`), so a token found only
// as the quote side of its pools can still be picked by name (Codex token r1, 4). A pool listed twice counts once
// (r1, 5). A pool whose base token the answer does not describe makes the whole answer incomplete: an error, never
// "no tokens found" (r1, 4).
export function parseSearch(body: unknown, query?: string): TokenHit[] {
  const root = obj(body)
  if (!root || !Array.isArray(root.data)) throw shapeError('search results')
  const tokens = new Map<string, { coingeckoId: string | null; name: string; symbol: string; unnamed?: boolean }>()
  for (const t of arr(root.included)) {
    const a = obj(obj(t)?.attributes)
    const address = str(a?.address)
    const symbol = label(a?.symbol)
    if (obj(t)?.type === 'token' && address && symbol)
      tokens.set(address, {
        coingeckoId: str(a?.coingecko_coin_id),
        name: label(a?.name) ?? symbol,
        symbol,
        ...(label(a?.name) === null ? { unnamed: true } : {}),
      })
  }
  const q = query === undefined ? '' : nameKey(query)
  const asked = (t: { name: string; symbol: string }) =>
    q !== '' && (nameKey(t.symbol).includes(q) || nameKey(t.name).includes(q))
  const out = new Map<string, TokenHit>()
  // Each pool once, with the reserve it was first listed with (adversary r9).
  const pools = new Map<string, number | null>()
  for (const p of root.data) {
    const id = str(obj(p)?.id)
    const rel = obj(obj(p)?.relationships)
    const base = idAddress(obj(obj(rel?.base_token)?.data)?.id)
    const t = base ? tokens.get(base) : undefined
    if (!base || !t) throw shapeError('search results')
    // The Worker asks for the quote tokens too, so one left out, or a pool with no quote side named, makes the answer
    // incomplete: it may be the bigger token of the same name (Codex token r2, 2; adversary r34).
    const quote = idAddress(obj(obj(rel?.quote_token)?.data)?.id)
    if (!quote || (quote !== base && !tokens.has(quote))) throw shapeError('search results')
    const qt = quote && quote !== base ? tokens.get(quote) : undefined
    const reserve = money(obj(obj(p)?.attributes)?.reserve_in_usd)
    if (id && pools.has(id)) {
      // The same pool listed twice with different reserves: which one is right is not known (Codex token r2, 4).
      if (pools.get(id) !== reserve)
        for (const a of [base, qt && asked(qt) ? quote : null]) {
          const seen = a ? out.get(a) : undefined
          if (seen) seen.unreported = true
        }
      continue
    }
    if (id) pools.set(id, reserve)
    for (const [address, tok] of qt && asked(qt)
      ? ([
          [base, t],
          [quote!, qt],
        ] as const)
      : ([[base, t]] as const)) {
      const seen = out.get(address) ?? { address, liquidityUsd: null, pools: {}, ...tok }
      out.set(address, seen)
      if (id) seen.pools![id] = reserve
      if (reserve === null) seen.unreported = true
      else seen.liquidityUsd = (seen.liquidityUsd ?? 0) + reserve
    }
  }
  return [...out.values()].sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1))
}

export function parseMarket(body: unknown, address: string): TokenMarket {
  const data = obj(obj(body)?.data)
  const a = obj(data?.attributes)
  if (!a || str(a.address) !== address) throw shapeError('token details')
  const symbol = label(a.symbol) ?? '?'
  // Only the pools the token answer names as its top pools, and only once each: another pool in the answer, even a
  // bigger one, is not this token's (Codex token r1, 1).
  const top = new Set(
    arr(obj(obj(data?.relationships)?.top_pools)?.data)
      .map((r) => str(obj(r)?.id))
      .filter((x) => x !== null),
  )
  const pools: Pool[] = []
  // What the pools that name this token as a side hold and trade together; the totals cannot be less (adversary r12).
  let listed = 0
  let traded = 0
  // The top pools read in full: a top pool the answer leaves out, or describes without its address or its sides,
  // leaves the biggest pool unknown (Codex token r2, 3; adversary r34).
  const read = new Set<string>()
  for (const p of arr(obj(body)?.included)) {
    const po = obj(p)
    const pa = obj(po?.attributes)
    const poolAddress = str(pa?.address)
    const poolId = str(po?.id)
    if (po?.type !== 'pool' || !pa || !poolAddress || !poolId || !top.has(poolId)) continue
    if (idAddress(poolId) !== poolAddress || pools.some((x) => x.address === poolAddress)) continue
    const day = obj(obj(pa.transactions)?.h24)
    const rel = obj(po.relationships)
    const isBase = idAddress(obj(obj(rel?.base_token)?.data)?.id) === address
    const isQuote = idAddress(obj(obj(rel?.quote_token)?.data)?.id) === address
    if (!isBase && !isQuote) continue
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
    const buyers = clash ? null : isBase ? count(day?.buyers) : count(day?.sellers)
    const sellers = clash ? null : isBase ? count(day?.sellers) : count(day?.buyers)
    listed += money(pa.reserve_in_usd) ?? 0
    traded += money(obj(pa.volume_usd)?.h24) ?? 0
    read.add(poolId)
    pools.push({
      address: poolAddress,
      buyers24h: buyers,
      // -100% means a price of zero: beside a price above zero it is contradictory, so not reported (adversary r6).
      change24h: change !== null && change > -100 ? change : null,
      createdAt: poolDate(pa.pool_created_at),
      name: label(pa.name) ?? poolAddress,
      reserveUsd: money(pa.reserve_in_usd),
      sellers24h: sellers,
      traders24h: clash ? null : traders,
      volume24h: money(obj(pa.volume_usd)?.h24),
    })
  }
  pools.sort((x, y) => (y.reserveUsd ?? -1) - (x.reserveUsd ?? -1))
  // A top pool without a reserve cannot be placed by size, so it may be the biggest (adversary r34).
  const poolsMissing = [...top].some((id) => !read.has(id)) || pools.some((x) => x.reserveUsd === null)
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
    // The biggest pool's move only: a small pool's move is not the token's (adversary r16), and with a top pool left
    // out of the answer the biggest is not known (Codex token r2, 3).
    change24h: poolsMissing ? null : (pools[0]?.change24h ?? null),
    coingeckoId: str(a.coingecko_coin_id),
    fdvUsd: clash ? null : fdv,
    liquidityUsd: total !== null && total < listed * 0.99 ? null : total,
    marketCapUsd: clash ? null : cap,
    name: label(a.name) ?? symbol,
    ...(label(a.name) === null ? { unnamed: true } : {}),
    pools,
    poolsMissing,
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
  // No launchpad block (absent or null) means no launchpad. A block that is there but not readable is not "no
  // launchpad": whether it is still on its bonding curve is unknown (Codex token r1, 2).
  const hasLaunch = a.launchpad_details !== undefined && a.launchpad_details !== null
  const launch = obj(a.launchpad_details)
  const score = num(a.gt_score)
  return {
    bondingCurve: !hasLaunch ? false : launch && typeof launch.completed === 'boolean' ? !launch.completed : null,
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
// Liquidity as every place on the screen prints it, so the market facts never round a thin token up to the line
// that the check below them says it is under (Codex token r1, 14).
export const liquidityText = (n: number): string =>
  n < RULES.thinLiquidityUsd ? under(n, RULES.thinLiquidityUsd) : usd(n)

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
  namedWallets: number | null = listedWallets,
): Check[] {
  return [
    ...infoChecks(info, listedTop10, listedWallets, namedWallets),
    ...marketChecks(m, now),
    ...(copy ? [copy] : []),
  ]
}

const missing = (title: string): Check => ({ detail: 'CoinGecko did not report this.', title, tone: 'unknown' })

// The rows that need the market answer, each not reported: when that answer cannot be read, the safety details still
// show what they found, and their warnings still count (Codex token r1, 9).
export const MARKET_ROWS = ['Liquidity', 'Pool age', 'Buyers and sellers', 'Name copies'] as const
export const marketMissing = (): Check[] => MARKET_ROWS.map(missing)

// The checks read from the safety details (and the top-holders list beside them).
export function infoChecks(
  info: TokenInfo | null,
  listedTop10: number | null = null,
  // How many wallets the list read with `listedTop10` names; and the most wallets any top-holders answer named, which
  // the holder count can never be below (Codex token r7, 1).
  listedWallets: number | null = null,
  namedWallets: number | null = listedWallets,
): Check[] {
  const out: Check[] = []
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
      top10 === null || holderCount === null || holderCount < 1 || holderCountImpossible(info.holders)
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
            : holderClash(holderCount, namedWallets)
              ? {
                  detail: `CoinGecko’s answers disagree: ${namedWallets} wallets are listed below, more than the ${holderCount} holders it counts.`,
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

  return out
}

// The checks read from the market answer.
function marketChecks(m: TokenMarket, now: number): Check[] {
  const out: Check[] = []
  const liq = m.liquidityUsd
  out.push(
    liq === null
      ? missing('Liquidity')
      : liq < RULES.thinLiquidityUsd
        ? {
            detail: `${liquidityText(liq)} of it sits in all its pools together, so a sale can move the price a lot.`,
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
  const partial = born.length < m.pools.length || !!m.poolsMissing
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

  const top = m.poolsMissing ? undefined : m.pools[0]
  if (top && top.buyers24h !== null && top.sellers24h !== null) {
    const { buyers24h: b, sellers24h: s, traders24h: t } = top
    // Different wallets, not buyers plus sellers: ten wallets that each bought and sold are ten traders, not twenty.
    // Without CoinGecko's count of different wallets, the larger of the two is all that is known (Codex token r1, 10).
    const wallets = t ?? Math.max(b, s)
    out.push(
      wallets < RULES.minTraders
        ? {
            detail: `In its biggest pool over 24 hours: ${b} buyers, ${s} sellers, ${t === null ? `perhaps only ${wallets}` : wallets} different ${wallets === 1 ? 'wallet' : 'wallets'} in all, too few to read anything from.`,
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
// "At least 10 times" is compared with a hair of slack: 12345.02 * 10 is 123450.20000000001 in binary floating point, so
// exactly ten times would fail a plain >= (adversary r36).
export const COPY_RATIO = 10

// Does another token use this one's symbol or name and trade far more? `hits` is a search for the symbol (parseSearch),
// or null when that search could not be made or failed. A token listed on CoinGecko is not called a copy.
// `listedAs` is the coin id another answer about this token gives (the safety details), when it has one.
export function lookalike(m: TokenMarket, answers: TokenHit[] | null, listedAs: string | null = null): Check {
  const title = 'Name copies'
  if (!answers) return { detail: 'We could not search for other tokens with this name.', title, tone: 'unknown' }
  const hits = mergeHits(answers)
  const same = (a: string, b: string) => nameKey(a) !== '' && nameKey(a) === nameKey(b)
  // This token's liquidity is CoinGecko's total for all its pools, the figure the report prints. Not one pool alone
  // (adversary r4), not the sum of the few pools the answer lists (adversary r5), and unknown is never zero.
  const own = m.liquidityUsd
  if (own === null)
    return { detail: 'CoinGecko did not report this token’s liquidity to compare.', title, tone: 'unknown' }
  // The search lists this token too. If it calls it a CoinGecko coin and the token answer does not, the two disagree,
  // so whether it is listed is not known (adversary r12).
  // Both searches (symbol and name) can list it, and their cached answers can differ: read every listing (adversary r32).
  // Each answer's own listing, before they are merged: any one of them can contradict the token answer.
  const selves = answers.filter((h) => h.address === m.address)
  if (!m.coingeckoId && (selves.some((h) => h.coingeckoId) || listedAs))
    return {
      detail: 'CoinGecko’s answers disagree on whether this token is listed, so it is not compared.',
      title,
      tone: 'unknown',
    }
  // The search's figure for this token covers only the pools it found, so it is at most the total. If it is more,
  // the two answers contradict each other and neither is a fact to compare against (adversary r31).
  if (selves.some((h) => h.liquidityUsd !== null && h.liquidityUsd > own * 1.01))
    return {
      detail: 'CoinGecko’s answers disagree on this token’s liquidity, so it is not compared.',
      title,
      tone: 'unknown',
    }
  // Each search answer is one read, and it lists a token at most once, so every listing of a token is one
  // observation: the name and the reserve it gives were read together. A copy warning needs one observation that by
  // itself names the token like this one and reports ten times its liquidity: a name from one read and a reserve from
  // another never make one (Codex token r5, 1). A name an answer left out is not a name it reported.
  // Both names must be ones CoinGecko gave: a symbol standing in for a missing name, on either side, matches nothing
  // (Codex token r6, 2). A shared symbol still counts on its own.
  const namesakeIn = (h: TokenHit) => same(h.symbol, m.symbol) || (!h.unnamed && !m.unnamed && same(h.name, m.name))
  const differ = (xs: string[]) => new Set(xs.map(nameKey)).size > 1
  // No floor under this token's own figure: $2.50 against $0.25 is ten times too (Codex token r1, 13).
  const far = (v: number | null | undefined) =>
    v !== null && v !== undefined && v >= own * COPY_RATIO * (1 - 1e-9) && v > own
  type Seen = { disputed: boolean; split: boolean; token: TokenHit; witness: TokenHit | undefined }
  const others: Seen[] = []
  for (const token of hits) {
    if (token.address === m.address) continue
    const obs = answers.filter((h) => h.address === token.address)
    if (!obs.some(namesakeIn)) continue
    // Two reads that give the same token two different symbols, or two different names, disagree on what it is
    // called, so neither settles whether it shares this one's name (Codex token r5, 1).
    const disputed = differ(obs.map((h) => h.symbol)) || differ(obs.filter((h) => !h.unnamed).map((h) => h.name))
    const witness = obs
      .filter((h) => namesakeIn(h) && !h.unreported && far(h.liquidityUsd))
      .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0]
    // Ten times bigger only in a read that did not itself give the same name.
    const split = !witness && obs.some((h) => far(h.liquidityUsd))
    others.push({ disputed, split, token, witness })
  }
  const bigger = others
    // Only a namesake whose every pool was reported: a part of its liquidity is not what it holds (Codex token r2, 4).
    .filter((o) => o.witness && !o.disputed && !o.token.unreported)
    .map((o) => o.witness!)
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0]
  // A same-name token whose liquidity CoinGecko did not report could be the bigger one: unknown, never a pass
  // (adversary r10). So could one with some pools unreported or listed twice with different figures (adversary r32, Codex
  // token r2, 4).
  // A token listed on CoinGecko is still not called a copy.
  // So could one that is ten times bigger only when the pools of two searches, read at different times, are added up
  // (Codex token r4, 3), one whose two reads disagree on its name, and one ten times bigger only in a read that did not
  // give the name (Codex token r5, 1).
  const why = (o: Seen): string | null => {
    const h = o.token
    if (h.liquidityUsd === null) return 'its liquidity'
    if (h.unreported) return 'one clear figure for all its pools'
    if (o.disputed && (o.witness || o.split || far(h.joined))) return 'one name for it in every read'
    if (o.split) return 'its name and that liquidity in one read'
    if (far(h.joined)) return 'all its pools in one read'
    return null
  }
  const open = others.map((o) => ({ o, reason: why(o) })).find((x) => x.reason !== null)
  const unmeasured = open && { ...open.o.token, reason: open.reason! }
  if (!bigger && unmeasured && !m.coingeckoId)
    return {
      detail: `${unmeasured.symbol} (${unmeasured.name}, ${unmeasured.address}) uses the same name, but CoinGecko did not report ${unmeasured.reason} to compare.`,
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
      // The search reads one page of pools, so this is all it can say (Codex token r1, 4).
      detail: `No token with far more liquidity uses the name ${m.symbol} in the top results of CoinGecko’s pool search.`,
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
    // Dust is "under $0.01", never "at least $0.00"; this one's figure is printed as everywhere else, so a thin token is
    // never rounded up to its line (adversary r44).
    detail: `${them} has ${bigger.liquidityUsd! < 0.01 ? 'under $0.01' : `at least ${usdAtLeast(bigger.liquidityUsd!)}`} across its pools, against ${liquidityText(own)} in all of this one’s pools, and this one is not listed on CoinGecko. Check you have the right address.`,
    title: 'May be a copy of another token',
    tone: 'bad',
  }
}

// What a hit's pools by id add up to; less than its liquidityUsd when it counted a pool with no id.
const byId = (h: TokenHit) => Object.values(h.pools ?? {}).reduce<number>((s, r) => s + (r ?? 0), 0)

// One token found by both searches (symbol and name) is one token. The two answers are cached apart, so they can be
// read minutes apart, and the same pool can come back with two reserves: which one is right is not known, so the
// token has no one clear figure, and the bigger reserve is never taken (Codex token r3, 3). A pool only one answer
// lists is added once. A token counted from pools with no id cannot be matched pool by pool, so two different figures
// for it are not one clear figure either.
export function mergeHits(hits: TokenHit[]): TokenHit[] {
  const out = new Map<string, TokenHit>()
  for (const h of hits) {
    const seen = out.get(h.address)
    if (!seen) {
      out.set(h.address, { ...h, pools: h.pools && { ...h.pools } })
      continue
    }
    seen.coingeckoId = seen.coingeckoId ?? h.coingeckoId
    // A name one answer gave is shown over the symbol another answer stood in for it.
    if (seen.unnamed && !h.unnamed) {
      seen.name = h.name
      delete seen.unnamed
    }
    if (h.unreported) seen.unreported = true
    const matched =
      seen.pools && h.pools && byId(seen) === (seen.liquidityUsd ?? 0) && byId(h) === (h.liquidityUsd ?? 0)
    if (!matched) {
      if (seen.liquidityUsd !== h.liquidityUsd) seen.unreported = true
      continue
    }
    // Pools only the other answer lists are not added to this one's figure: their reserves were read at another time,
    // so the sum may never have existed. The figure stays the bigger of the two reads, each true when it was read
    // (Codex token r4, 3).
    let joined = seen.joined ?? seen.liquidityUsd ?? 0
    let added = false
    for (const [id, r] of Object.entries(h.pools!)) {
      if (!(id in seen.pools!)) {
        seen.pools![id] = r
        if (r !== null) joined += r
        added = true
      } else if (seen.pools![id] !== r) seen.unreported = true
    }
    if (added) {
      seen.joined = joined
      seen.liquidityUsd =
        seen.liquidityUsd === null || h.liquidityUsd === null
          ? (seen.liquidityUsd ?? h.liquidityUsd)
          : Math.max(seen.liquidityUsd, h.liquidityUsd)
    }
  }
  return [...out.values()]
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
  // The name check reads one page of CoinGecko's pool search, so its pass is bounded: the verdict says so (Codex token
  // r2, 2).
  const bounded = cs.some((c) => c.title === 'No bigger token with this name')
  return {
    detail: `That does not make it safe. It is what CoinGecko’s data shows right now${bounded ? ', and the name check covers only the top results of its pool search' : ''}.`,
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
    // A high under the open, close or low, or a low over the open or close, cannot be (adversary r44).
    if (
      open! <= 0 ||
      low! <= 0 ||
      close! <= 0 ||
      high! < Math.max(open!, close!, low!) ||
      low! > Math.min(open!, close!) ||
      volume! < 0
    )
      continue
    // The same limit as every other dollar figure (adversary r9).
    if (high! >= MAX_USD || volume! >= MAX_USD) continue
    out.push({ close: close!, high: high!, t: t! * 1000, volume: volume! })
  }
  return out.sort((a, b) => a.t - b.t).filter((c, i, all) => i === 0 || c.t !== all[i - 1]!.t)
}

export type ChartStats = {
  // A 4-hour candle is missing from the days before the last 24 hours, so they have no average: not the same as no
  // trading in them (adversary r30).
  earlierMissing: boolean
  // Whole days the candles cover, at most 7. A pool opened 3 days ago has 3, and the screen says so (adversary r10).
  days: number
  // Below zero: how far the last close is under the highest price of the 7 days, in percent.
  fromHighPct: number
  // A 4-hour candle is missing anywhere in the chart: its high is not the period's high, and the line would join
  // closes that are not neighbours, so neither is shown (Codex token r2, 6).
  gapped: boolean
  high: number
  last: number
  // When the 4 hours of the last close started.
  lastAt: number
  // When the 24 hours that volume24h covers end: the end of the newest closed candle, never an open one (Codex token
  // r2, 8).
  volumeTo: number
  // The last 24 hours' volume against the average day of the days before it; null when those had no trading or a
  // 4-hour candle is missing from them.
  volumeRatio: number | null
  // Null when a 4-hour candle of the last 24 hours is missing: a part of the day is not the day (Codex token r1, 6).
  volume24h: number | null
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
// A candle that starts after `now` has not happened: it is dropped, never read as the newest close (Codex token r1, 6).
export function untilNow(cs: Candle[], now: number): Candle[] {
  return cs.filter((c) => c.t <= now)
}
// The candles that had closed when CoinGecko's answer was read, the newest 7 days of them. A candle still open then
// has hours left to trade: its close is not a 4-hour close, and its volume is not those 4 hours' (Codex token r3, 4).
// `readAt` is when the Worker read the answer from CoinGecko, never when the phone received it: a saved answer can be
// minutes old.
export function closedWeek(cs: Candle[], readAt: number): Candle[] {
  const closed = cs.filter((c) => c.t + CANDLE_MS <= readAt)
  const last = closed[closed.length - 1]
  return last ? closed.filter((c) => c.t > last.t - 7 * DAY_MS) : closed
}
// A week that cannot be shown because CoinGecko's answer misses candles, not because the pool traded too little: a hole
// between the closed candles, however few there are (adversary r39); closed candles that stop before the newest one
// that had closed by the read, with or without a later one in the answer (adversary r38, r41: the Worker asks for empty
// intervals too, so a quiet pool still gets its flat candles up to the read); or, for a pool known to have opened before
// the week, closed candles that start after the week does, however few are left (adversary r40). Candles that all have
// no volume show no trading whatever is missing, so they say so (adversary r4).
export function historyGap(closed: Candle[], readAt: number, createdAt?: string | null): boolean {
  const last = closed[closed.length - 1]
  if (!last || !closed.some((c) => c.volume > 0)) return false
  if (closed.length < Math.round((last.t - closed[0]!.t) / CANDLE_MS) + 1) return true
  return oldestMissing(closed[0]!.t, last.t, createdAt) || newestMissing(last.t, readAt)
}
// The newest closed candle starts at least two candles before the read: the one after it had closed too, at the read
// itself included (adversary r39).
const newestMissing = (t: number, readAt: number) => readAt - t >= 2 * CANDLE_MS
// A pool that opened before the 42-candle window ending with the newest candle should have every candle of it: when its
// candles start later, its oldest ones are missing, however many (adversary r36, r40).
function oldestMissing(first: number, lastT: number, createdAt?: string | null): boolean {
  const opened = createdAt ? Date.parse(createdAt) : NaN
  const windowStart = lastT - (7 * CANDLES_PER_DAY - 1) * CANDLE_MS
  return Number.isFinite(opened) && opened <= windowStart && first > windowStart
}
export function chartStats(all: Candle[], now?: number, createdAt?: string | null): ChartStats | null {
  const cs = now === undefined ? all : untilNow(all, now)
  if (cs.length < MIN_CANDLES) return null
  if (now !== undefined && newestMissing(cs[cs.length - 1]!.t, now)) return null
  // Empty intervals come back as flat candles with no volume: a week of them is no trading to read (adversary r4).
  if (!cs.some((c) => c.volume > 0)) return null
  const high = Math.max(...cs.map((c) => c.high))
  const last = cs[cs.length - 1]!.close
  // By time, not by count: a candle parseChart dropped must not pull an older one into "the last 24 hours" (adversary r2).
  const lastT = cs[cs.length - 1]!.t
  // The day's volume is read from closed candles only, and labelled with when they end: an open candle has a few
  // minutes of trading, and a chart that ends hours before the read is not "the last 24 h" (Codex token r2, 8).
  const closed = now === undefined ? cs : cs.filter((c) => c.t + CANDLE_MS <= now)
  const volumeTo = closed.length ? closed[closed.length - 1]!.t + CANDLE_MS : lastT + CANDLE_MS
  const cut = volumeTo - DAY_MS
  const recent = closed.filter((c) => c.t >= cut)
  const before = closed.filter((c) => c.t < cut)
  // A pool with no trades in 4 hours still has that candle (flat, volume 0); a candle that is not there is not known.
  const volume24h = recent.length >= CANDLES_PER_DAY ? recent.reduce((s, c) => s + c.volume, 0) : null
  // The earlier candles start at before[0].t and run up to the first candle of the day (cut).
  const beforeDays = before.length ? (cut - before[0]!.t) / DAY_MS : 0
  const gaps = before.length < Math.round(beforeDays * CANDLES_PER_DAY)
  const perDay = beforeDays >= 1 && !gaps ? before.reduce((s, c) => s + c.volume, 0) / beforeDays : 0
  // By time, like the last day: from the first candle's start to the last candle's end. The small allowance keeps a
  // full week whose newest 4 hours are still open at 7.
  const opened = createdAt ? Date.parse(createdAt) : NaN
  // To the real clock when it is known: the newest candle may still be open, so its end can be hours ahead, and
  // the pool-age check counts to now (adversary r27).
  const end = now !== undefined ? Math.min(now, lastT + CANDLE_MS) : lastT + CANDLE_MS
  const age = Number.isFinite(opened) ? Math.floor((end - opened) / DAY_MS) : 7
  const span = (lastT + CANDLE_MS - cs[0]!.t) / DAY_MS
  const rounded = Math.min(7, age, Math.floor(span + 1 / CANDLES_PER_DAY))
  // The allowance rounds a span one candle short up to the whole day. That candle is then missing when the pool is
  // known to be old enough to have it; with no opening date the pool may be younger, so only the whole days the
  // candles cover are claimed (adversary r35).
  const short = span < rounded
  // Oldest candles missing for a pool older than the window: the period is still the week (adversary r36).
  const frontMissing = oldestMissing(cs[0]!.t, lastT, createdAt)
  const days = frontMissing ? 7 : short && !Number.isFinite(opened) ? Math.floor(span) : rounded
  // Under two whole days there is no day before the last to compare with, so no week to show (adversary r26).
  if (days < 2) return null
  return {
    days,
    earlierMissing: gaps || frontMissing,
    fromHighPct: ((last - high) / high) * 100,
    gapped: cs.length < Math.round((lastT - cs[0]!.t) / CANDLE_MS) + 1 || frontMissing || (short && days === rounded),
    high,
    last,
    lastAt: lastT,
    volumeRatio: perDay > 0 && volume24h !== null ? volume24h / perDay : null,
    volume24h,
    volumeTo,
  }
}

// How many different wallets the top-holders list names.
export function listedWalletCount(holders: Holder[]): number {
  return new Set(holders.map((h) => h.address)).size
}

// The holder count is fewer than the wallets listed on the same screen: the two answers disagree (adversary r15).
// The holder count cannot be true beside the shares in the same answer, so it is not data (the check says not
// reported, and the Market table leaves the count out: adversary r33).
export function holderCountImpossible(h: TokenInfo['holders'] | undefined): boolean {
  const count = h?.count ?? null
  if (count === null) return false
  const top10 = h?.top10Pct ?? null
  // More than 10 holders, yet the top 10 hold less than an even split would give them.
  if (count > 10 && top10 !== null && top10 < 1000 / count - 0.05) return true
  // Fewer holders than the shares need: 25 holders beside a share held past the 40th wallet (adversary r23).
  return count < (h?.walletsAtLeast ?? 0)
}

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

// What a top-holders answer gives to check the summary against: the share its first 10 wallets hold together and how
// many wallets it lists, read together as one observation. Only a complete answer gives one: at least one wallet, and
// a share for each of the first ten. An answer with no wallets or a missing share, whatever its status and whether or
// not an answer came before it, gives no evidence, so the holder row is not reported (`incomplete`, Codex token r5, 2
// and r6, 3). After a complete answer, a later one that is incomplete, or lists fewer wallets, keeps the earlier
// observation whole, still marked incomplete: a disagreement that one showed is not undone, and it passes nothing
// (Codex token r6, 1).
// `named` is separate: every different wallet an answer names is a holder, with or without its share, so the most any
// answer named is the fewest holders there are, and it is checked against the holder count even when the answer is
// incomplete (Codex token r7, 1). `wallets` stays the count read together with `share`.
export type HolderEvidence = { incomplete: boolean; named: number | null; share: number | null; wallets: number | null }
export type HolderList = { evidence?: HolderEvidence; holders: Holder[]; updatedAt: string | null }

function ownEvidence(holders: Holder[]): HolderEvidence {
  const share = holders.length ? listedShare(holders) : null
  const named = holders.length ? listedWalletCount(holders) : null
  return share === null
    ? { incomplete: true, named, share: null, wallets: null }
    : { incomplete: false, named, share, wallets: named }
}

export function holderEvidence(list: HolderList): HolderEvidence {
  return list.evidence ?? ownEvidence(list.holders)
}

// The next top-holders answer, with the evidence it compares by: its own when it is complete and lists no fewer
// wallets than any earlier answer named, else the earlier share observation, whole, with the most wallets either named.
export function carryHolderEvidence<T>(earlier: unknown, next: T): T {
  const asList = (v: unknown): HolderList | null =>
    v !== null && typeof v === 'object' && Array.isArray((v as HolderList).holders) ? (v as HolderList) : null
  const was = asList(earlier)
  const now = asList(next)
  if (!was || !now) return next
  const own = ownEvidence(now.holders)
  const before = holderEvidence(was)
  const named = Math.max(own.named ?? 0, before.named ?? 0) || null
  // Fewer wallets than an earlier answer named: this list is not the whole top of the holders either.
  if (own.incomplete || (before.named !== null && own.wallets! < before.named))
    now.evidence = { incomplete: true, named, share: before.share, wallets: before.wallets }
  return next
}

// A holder's share of the supply, never rounded to nothing or to all of it (adversary r10).
export function share(p: number): string {
  if (p > 0 && p < 0.01) return 'under 0.01%'
  if (p < 100 && p > 99.99) return 'over 99.99%'
  return `${p.toFixed(2)}%`
}

export type Holder = { address: string; label: string | null; pct: number | null; valueUsd: number | null }

// Top holders, largest first. The answer's id must name this token.
export function parseHolders(body: unknown, address: string): HolderList {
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
    const row: Holder = {
      address: who,
      label: str(o?.label),
      pct: pct !== null && pct >= 0 && pct <= 100 ? pct : null,
      valueUsd: value !== null && value >= 0 ? value : null,
    }
    // A wallet listed twice is one wallet: shown and counted once. If the two rows give it different holdings, which
    // is right is not known, so that figure is not reported (Codex token r1, 11).
    const seen = holders.find((x) => x.address === who)
    if (!seen) holders.push(row)
    else {
      if (seen.pct !== row.pct) seen.pct = null
      if (seen.valueUsd !== row.valueUsd) seen.valueUsd = null
      seen.label = seen.label ?? row.label
    }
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
// `atLeast`: the fewest holders the same token's holder shares and holder list need. A newest count under it cannot be
// true, whichever answer gave it (Codex token r3, 5). `top10`: the top-10 share from the same answer, held to the
// newest count by the same rule as the details' own count (adversary r38).
export function holderHistoryProblem(
  ps: HolderPoint[],
  at: number,
  count: number | null,
  atLeast: number | null = null,
  top10: number | null = null,
): string | null {
  const last = ps[ps.length - 1]
  if (!last) return null
  // A count dated after the answer arrived has not happened yet (Codex token r1, 6). An hour is allowed for clocks.
  if (last.t > at + 3_600_000) return 'CoinGecko’s holder history has a count dated after today, so no trend is shown.'
  const age = Math.floor((at - last.t) / DAY)
  if (age > 2) return `CoinGecko’s holder history for this token ends ${age} days ago, so no trend is shown.`
  // A day of no holders is a snapshot CoinGecko did not fill, not a token everyone sold: a traded token always has
  // holders, and the details' own count under 1 is likewise not reported (adversary r22).
  if (!(last.count >= 1))
    return 'CoinGecko’s holder history ends on a day with no holders counted, so no trend is shown.'
  // The same unfilled snapshot earlier on would be drawn as a drop to 0 or read as "from 0" (adversary r23).
  if (ps.some((p) => !(p.count >= 1)))
    return 'CoinGecko’s holder history has a day with no holders counted, so no trend is shown.'
  if (
    (atLeast !== null && last.count < atLeast) ||
    holderCountImpossible({ count: last.count, top10Pct: top10, updatedAt: null })
  )
    return 'CoinGecko’s holder history disagrees with its own holder shares, so no trend is shown.'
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
