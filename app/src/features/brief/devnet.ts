// The maintainer memo must only ever go to Solana devnet. The cluster id alone is not enough:
// Settings lets a user point the "devnet" entry at any RPC URL, so the RPC's genesis hash is checked.
// Devnet genesis hash, read from https://api.devnet.solana.com (getGenesisHash) on 2026-12-10.
export const DEVNET_GENESIS_HASH = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'

export function assertDevnetGenesis(genesisHash: string): void {
  if (genesisHash !== DEVNET_GENESIS_HASH) {
    throw new Error('The selected RPC is not Solana devnet. Team updates are only signed on devnet.')
  }
}
