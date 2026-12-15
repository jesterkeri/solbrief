// What the user told us at setup. It stays on this phone (MMKV) and travels to GET /brief in the
// query; the backend stores it only while alerts are on (push/alerts.ts). Pure helpers here are tested on node; the store is in
// profile-store.ts.

export type Watch = { market: boolean; work: boolean; dev: boolean }

export type Profile = {
  done: boolean
  name: string
  watch: Watch
  tokens: string[]
  skills: string[]
  region: string
  packages: Record<string, number>
}

export const EMPTY_PROFILE: Profile = {
  done: false,
  name: '',
  packages: {},
  region: '',
  skills: [],
  tokens: [],
  watch: { dev: false, market: false, work: false },
}

// The tokens the backend watches (backend/src/config.ts PRICE_TOKENS; profile.test.ts checks they match).
// Signup picks up to 3. `pool`: the backend also watches a pool of this token for withdrawals.
export const STARTER_TOKENS: readonly { coingeckoId: string; name: string; pool?: true; symbol: string }[] = [
  { coingeckoId: 'jupiter-exchange-solana', name: 'Jupiter', pool: true, symbol: 'JUP' },
  { coingeckoId: 'bonk', name: 'Bonk', pool: true, symbol: 'BONK' },
  { coingeckoId: 'solana', name: 'Solana', pool: true, symbol: 'SOL' },
  { coingeckoId: 'seeker', name: 'Seeker', symbol: 'SKR' },
  { coingeckoId: 'pudgy-penguins', name: 'Pudgy Penguins', symbol: 'PENGU' },
  { coingeckoId: 'dogwifcoin', name: 'dogwifhat', symbol: 'WIF' },
  { coingeckoId: 'pyth-network', name: 'Pyth Network', symbol: 'PYTH' },
  { coingeckoId: 'jito-governance-token', name: 'Jito', symbol: 'JTO' },
  { coingeckoId: 'raydium', name: 'Raydium', symbol: 'RAY' },
  { coingeckoId: 'orca', name: 'Orca', symbol: 'ORCA' },
  { coingeckoId: 'render-token', name: 'Render', symbol: 'RENDER' },
  { coingeckoId: 'helium', name: 'Helium', symbol: 'HNT' },
]
export const MAX_SIGNUP_TOKENS = 3

// Skill chips as the design names them, and the Superteam skill names each one matches. Listings
// carry Superteam's own names, so a chip sends every name it stands for.
export const SKILL_CHIPS: { label: string; skills: string[] }[] = [
  { label: 'Video', skills: ['Video'] },
  { label: 'Writing', skills: ['Writing', 'Content'] },
  { label: 'Design', skills: ['Design', 'UI/UX Design'] },
  { label: 'Frontend', skills: ['Frontend', 'React'] },
  { label: 'Backend', skills: ['Backend', 'Node.js'] },
  { label: 'Smart contracts', skills: ['Blockchain', 'Rust'] },
  { label: 'Mobile', skills: ['Mobile', 'React Native'] },
  { label: 'Social media', skills: ['Social Media', 'Growth'] },
  { label: 'Community', skills: ['Community', 'Community Manager'] },
  { label: 'Research', skills: ['Research'] },
]

export const REGIONS = [
  'Nigeria',
  'India',
  'Vietnam',
  'Germany',
  'United Kingdom',
  'United States',
  'Brazil',
  'Mexico',
  'Turkey',
  'Philippines',
  'Indonesia',
  'Malaysia',
  'Singapore',
  'UAE',
  'Kenya',
  'Ghana',
  'South Africa',
  'France',
  'Spain',
  'Italy',
  'Poland',
  'Ukraine',
  'Canada',
  'Argentina',
  'Japan',
  'South Korea',
  'Pakistan',
  'Other',
]

// The five packages the backend watches (backend/src/config.ts WATCHED_PACKAGES), with the major a
// typical repo declares today; the user can change it.
export const SDK_CHIPS: { pkg: string; label: string; major: number }[] = [
  { label: 'Solana Kit', major: 2, pkg: '@solana/kit' },
  { label: 'web3.js', major: 1, pkg: '@solana/web3.js' },
  { label: 'Anchor', major: 0, pkg: '@coral-xyz/anchor' },
  { label: 'Mobile Wallet Adapter', major: 2, pkg: '@solana-mobile/mobile-wallet-adapter-protocol' },
  { label: 'SPL Token', major: 0, pkg: '@solana/spl-token' },
]

// What the ranker reads, and all that ever leaves this phone: the name is not in it. Only what a ticked
// group asked for is included, so a group the user left out can never win their notification.
export type RankerProfile = {
  followedTokens: string[]
  skills: string[]
  region?: string
  declaredPackages: Record<string, number>
}

export function rankerProfile(p: Profile): RankerProfile {
  const skills = new Set<string>()
  if (p.watch.work) {
    for (const label of p.skills)
      for (const s of SKILL_CHIPS.find((c) => c.label === label)?.skills ?? []) skills.add(s)
  }
  return {
    declaredPackages: p.watch.dev ? { ...p.packages } : {},
    followedTokens: p.watch.market ? [...p.tokens] : [],
    skills: [...skills],
    ...(p.watch.work && p.region && p.region !== 'Other' ? { region: p.region } : {}),
  }
}

// The query GET /brief reads: the same profile an alert is ranked with (push/alerts.ts).
export function briefQuery(p: Profile): string {
  const r = rankerProfile(p)
  const q = new URLSearchParams()
  for (const t of r.followedTokens) q.append('token', t)
  for (const s of r.skills) q.append('skill', s)
  if (r.region) q.set('region', r.region)
  for (const [pkg, major] of Object.entries(r.declaredPackages)) q.append('pkg', `${pkg}:${major}`)
  return q.toString()
}

// Reads a stored profile; anything malformed falls back to the empty profile field by field.
export function parseProfile(raw: unknown): Profile {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [])
  const w = typeof o.watch === 'object' && o.watch !== null ? (o.watch as Record<string, unknown>) : {}
  const packages: Record<string, number> = {}
  if (typeof o.packages === 'object' && o.packages !== null) {
    for (const [k, v] of Object.entries(o.packages)) {
      if (SDK_CHIPS.some((c) => c.pkg === k) && Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1000)
        packages[k] = v as number
    }
  }
  return {
    done: o.done === true,
    name: typeof o.name === 'string' ? o.name.trim().slice(0, 40) : '',
    packages,
    region: typeof o.region === 'string' && REGIONS.includes(o.region) ? o.region : '',
    skills: strs(o.skills).filter((s) => SKILL_CHIPS.some((c) => c.label === s)),
    tokens: strs(o.tokens)
      .filter((s) => STARTER_TOKENS.some((t) => t.symbol === s))
      .slice(0, MAX_SIGNUP_TOKENS),
    watch: { dev: w.dev === true, market: w.market === true, work: w.work === true },
  }
}

// Demo replay: four people the judges can pick, each sent as a fixed query to GET /brief?replay=1.
export const REPLAY_PERSONAS = [
  { id: 'market', query: 'token=JUP&hold=BONK:500', sub: 'Follows JUP, holds BONK', title: 'Tokens and assets' },
  {
    id: 'work',
    query: 'skill=Video&region=Nigeria',
    sub: 'Video skills, based in Nigeria',
    title: 'Work and opportunities',
  },
  { id: 'dev', query: 'pkg=%40solana%2Fkit%3A2', sub: 'Repo uses @solana/kit 2.x', title: 'Developer updates' },
  { id: 'quiet', query: '', sub: 'Nothing crosses the line', title: 'A quiet day' },
] as const
export type ReplayPersona = (typeof REPLAY_PERSONAS)[number]
