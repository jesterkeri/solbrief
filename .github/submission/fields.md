# Superteam Earn submission fields

Listing: Long Tail: Seeker Mobile Apps with Coingecko Data. The form adds `https://` to links by itself.

## Link to your submission, and public GitHub repository

https://github.com/jesterkeri/solbrief

## Tweet link

https://x.com/solbrief/status/2132928941094564286

## Link to your installable APK

https://github.com/jesterkeri/solbrief/releases/latest

## Demo video (up to 3 minutes, showing the wallet flow)

https://youtu.be/aicA2ZQJ6ps

## Project name and one-line pitch

Sol Brief: your Solana day, ranked for you. It picks the one thing that matters to the tokens you follow, the work you do and the SDKs you use, and shows why it won.

## What role does Coingecko API play in your project?

Every live market event in Sol Brief comes from CoinGecko. Every 15 minutes our backend reads 24-hour moves for 12 Solana tokens from /simple/price, and liquidity withdrawals from three tracked pools (JUP, BONK, SOL) through the onchain liquidity_events endpoint. A move of 8% or more, or a withdrawal of $25,000 or more in one transaction, can become your top event, with the evidence shown. The brief also shows live prices and 24-hour moves for the tokens you follow. The API key stays on our backend, never in the APK, and CoinGecko is credited beside its data.

## How does your app use Solana (Mobile Wallet Adapter or Seeker Connect)?

Through Mobile Wallet Adapter, starting from the official expo-kit-wallet template. You connect your wallet, open a market event and sign a short note about it. The app checks that the network is devnet, builds a transaction with one SPL Memo tied to that event, and your wallet signs and sends it. You can then open it in the explorer. No tokens are transferred. The Wallet tab shows balance, activity, your .skr name and a "Seeker verified" chip if the wallet holds the Seeker Genesis Token.

## Team members' X handles

@jester_keri, @solbrief

## Any feedback on building with Coingecko API?

liquidity_events was the most useful endpoint for us. You get the USD amount and the transaction in one call, which is exactly what an alert needs. The annoying part is that it only covers PumpSwap and Meteora DAMM v2. The biggest JUP pool we found has about $1.3M in it, but the one we can track has about $40K. If you added Meteora DLMM, Orca and Raydium, we'd use it for a lot more.

## Anything else?

Fastest way to try it: go to Settings, open Demo replay, pick Tokens and assets and hit Start replay. Open the JUP card, scroll to Team response and sign a note with your wallet. You'll need a bit of devnet SOL for the fee. The replay is sample data so everyone sees the same thing, but your normal brief is live.
