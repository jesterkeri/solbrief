// Single place to change the starter tokens. Each entry: CoinGecko coin id, Solana mint,
// the ONE tracked pool, and where that pool came from.
//
// Pool constraint (CoinGecko docs): the liquidity events endpoint only supports Solana pools on
// PumpSwap and Meteora DAMM v2, other DEXes return 400.
// https://docs.coingecko.com/reference/pool-liquidity-events-contract-address.md
// So each pool below is the highest-liquidity pool on a supported DEX found in
// GeckoTerminal's top-pools-by-token list (same data as CoinGecko's onchain
// /onchain/networks/solana/tokens/{mint}/pools; scanned pages 1-6 on 2026-12-10).
// The deep JUP/BONK pools (Meteora DLMM, Orca, Raydium) are NOT supported by that endpoint, so the
// tracked pools here are small. Re-pick when a key is available (see README).

export type StarterToken = {
  symbol: string;
  coingeckoId: string;
  mint: string;
  pool: string;
  poolName: string;
  poolDex: "meteora-damm-v2" | "pumpswap";
  poolSource: string;
  provisional?: boolean;
};

const POOL_SOURCE =
  "GeckoTerminal top pools by token (api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}/pools), 2026-12-10";

export const NETWORK = "solana";

export const STARTER_TOKENS: StarterToken[] = [
  {
    symbol: "JUP",
    coingeckoId: "jupiter-exchange-solana",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    pool: "BEsACCmWexHxALNXE66XWWm2U1BmK41p541uAPz8dKcA",
    poolName: "SHACK / JUP",
    poolDex: "meteora-damm-v2",
    poolSource: POOL_SOURCE,
  },
  {
    symbol: "BONK",
    coingeckoId: "bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    pool: "CoD6KLgnW2wKe2UtnNjSQk4RSS6fMU4P2vwKqsUxK9Bf",
    poolName: "ASTY / Bonk",
    poolDex: "meteora-damm-v2",
    poolSource: POOL_SOURCE,
  },
  {
    // PROVISIONAL: the third starter token is not decided. One-line change: edit this entry.
    symbol: "SOL",
    coingeckoId: "solana",
    mint: "So11111111111111111111111111111111111111112",
    pool: "2AwaoV78Lvqb8u3YQdpJmG9rCGvaqP1n4g39T238TUad",
    poolName: "NOVA / SOL",
    poolDex: "pumpswap",
    poolSource: POOL_SOURCE,
    provisional: true,
  },
];

// Tokens watched for price moves only: no tracked pool, so no withdrawals. Id and mint of each were matched
// against CoinGecko's own list (GET /coins/list?include_platform=true, platforms.solana) on 2026-12-15.
export type PriceToken = Pick<StarterToken, "symbol" | "coingeckoId" | "mint">;
export const PRICE_ONLY_TOKENS: PriceToken[] = [
  { symbol: "SKR", coingeckoId: "seeker", mint: "SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3" },
  { symbol: "PENGU", coingeckoId: "pudgy-penguins", mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv" },
  { symbol: "WIF", coingeckoId: "dogwifcoin", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "PYTH", coingeckoId: "pyth-network", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
  { symbol: "JTO", coingeckoId: "jito-governance-token", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL" },
  { symbol: "RAY", coingeckoId: "raydium", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "ORCA", coingeckoId: "orca", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE" },
  { symbol: "RENDER", coingeckoId: "render-token", mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof" },
  { symbol: "HNT", coingeckoId: "helium", mint: "hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux" },
];
// Every token whose price is collected and served (the app's token list, app/src/features/brief/data/profile.ts).
export const PRICE_TOKENS: PriceToken[] = [...STARTER_TOKENS, ...PRICE_ONLY_TOKENS];

export const WATCHED_PACKAGES = [
  "@solana/kit",
  "@solana/web3.js",
  "@coral-xyz/anchor",
  "@solana-mobile/mobile-wallet-adapter-protocol",
  "@solana/spl-token",
] as const;

export const EVENT_TYPES = ["price_move", "liquidity_withdrawal", "opportunity", "sdk_major"] as const;
