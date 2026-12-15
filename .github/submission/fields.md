# Superteam Earn submission fields

Listing: Long Tail: Seeker Mobile Apps with Coingecko Data. The form publishes no character limits (NOT FOUND, checked 14 Dec 2026), so every answer is kept short. Paste each block as is.

## 1. Public GitHub repository

https://github.com/jesterkeri/solbrief

## 2. Link to your installable APK

https://github.com/jesterkeri/solbrief/releases (preview APK published 14 Dec; a final build replaces it before submission)

## 3. Demo video (up to 3 minutes, showing the wallet flow)

(not recorded yet)

## 4. Project name and one-line pitch

Sol Brief: your Solana day, ranked for you. One thing that matters to the tokens you follow, the work you do and the SDKs you use, with the evidence and the reason it won.

## 5. What role does Coingecko API play in your project?

CoinGecko is where every live market event in Sol Brief comes from (the Demo replay uses fixed samples, labelled Sample). Every 15 minutes our backend reads /simple/price for the 24-hour moves of twelve Solana tokens and the onchain liquidity_events endpoint (kind=remove) for one tracked pool each of JUP, BONK and SOL, and stores what it reads without applying any threshold (prices once per token, 6-hour window and move size). A move of 8% or more, or a withdrawal of $25,000 or more in one transaction, can then compete in the ranking with Superteam opportunities and SDK releases. The withdrawal card shows the amount and the original transaction from CoinGecko, and in the Demo replay it beats the bigger BONK headline for someone who follows JUP. The brief also shows the live CoinGecko price and 24-hour move of each token you follow, with the time each was read. The key stays a Cloudflare Worker secret; the app gets CoinGecko data only from our own backend. Following CoinGecko's attribution guide, live CoinGecko data is credited "Powered by CoinGecko API", linked to coingecko.com/en/api, beside the data: under each CoinGecko card and the token prices in the feed, on its event page and in Settings.

## 6. How does your app use Solana (Mobile Wallet Adapter or Seeker Connect)?

Mobile Wallet Adapter, from the official expo-kit-wallet template. On any market event, the Team response card connects your wallet through MWA, checks the cluster is devnet by its genesis hash, builds a v0 transaction with one SPL Memo (solbrief:v1:<eventId>:<status>) and has the wallet sign and send it; the signature opens in the explorer. The Wallet tab shows balance and activity, the wallet's .skr domain and a "Seeker verified" chip when it holds the Seeker Genesis Token.

## 7. Team members' X handles

@jester_keri

## 8. Any feedback on building with Coingecko API? (optional)

The onchain liquidity_events endpoint is exactly what an alert app needs: one call gives the amount and the transaction. One thing limited us: it supports only PumpSwap and Meteora DAMM v2 pools, so for JUP and BONK we had to track small long-tail pools instead of their main ones.
