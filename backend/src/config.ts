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

export const WATCHED_PACKAGES = [
  "@solana/kit",
  "@solana/web3.js",
  "@coral-xyz/anchor",
  "@solana-mobile/mobile-wallet-adapter-protocol",
  "@solana/spl-token",
] as const;

export const EVENT_TYPES = ["price_move", "liquidity_withdrawal", "bounty", "job", "sdk_major"] as const;
