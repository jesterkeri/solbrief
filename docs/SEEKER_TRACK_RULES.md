# Long Tail: Seeker Mobile Apps track - full rules (read 7 Dec 2026)
Listing: https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data
Deadline 15 Dec 23:59 UTC. Submission counts on 7 Dec: Seeker 52, Consumer 154, Trading 183.

Prizes (USDC + Seekers from Solana Mobile; plans from CoinGecko):
1st $3,000 USDC + 3 Seekers + 1-yr Analyst | 2nd $2,000 + 2 Seekers + 1-yr | 3rd $1,250 + 1 Seeker + 1-yr | 4th/5th 1 Seeker + 6-month Analyst (no cash).
Winners do KYC with Solana Mobile before payout. Devices ship after 22 Dec subject to shipping availability in the winner's country (CHECK Nigeria). Places only to projects that meet the judging bar.

Requirements:
- Start from an official template: `npx solana-mobile@latest create` (templates.solanamobile.com). Mobile Wallet Adapter pre-wired.
- Native Android: Expo, React Native or Kotlin. NO web apps, PWAs, Bubblewrap, Solana Mobile webshell.
- Working wallet flow: connect + sign via Mobile Wallet Adapter or Seeker Connect. Judges install the APK and do it themselves.
- CoinGecko at the core + attribution wherever shown.
- API key NOT in the APK: call CoinGecko through a small proxy/backend you control. Never commit keys.
- Works against devnet or mainnet (either is fine). A Seeker is not required: any Android device/emulator + Fake Wallet works for building and the demo.
- Built during the hackathon; existing project only with a new clearly separate feature from 1 Dec described in README.
- One project, one track. A mobile app enters this track OR Consumer Apps. FAQ: "pick this track over Consumer Apps if the main thing you built is a mobile app."

Submit: public GitHub repo; installable APK link (GitHub release works); demo video <= 3 min showing the WALLET FLOW on Seeker/Android/emulator with Fake Wallet; name + one-line pitch; CoinGecko role; how it uses Solana (MWA or Seeker Connect); team X handles. README: setup + .env.example, "How Coingecko API is used", "How Solana Mobile is used", 2-4 screenshots/GIFs, new-since-1-Dec section.

Judging: usefulness (use next week?), CoinGecko data drives it, execution (judges install APK and run connect + sign), Solana via MWA/Seeker Connect, mobile UX + 3-min story. Lens: "does it only make sense on a phone, and does the wallet flow work when a judge installs the APK?" Bonus: SKR, Seeker Genesis Token, dApp Store-ready.

Not considered: web apps/PWAs/wrapped; broken wallet flow on install; claimed integrations not in code; template with new skin; slides/mockups/concept video only; leaked keys, fabricated results, one project in several tracks.

Ideas listed: price alerts with push + one-tap swap; scan-before-you-buy (camera QR); TAP TO PAY WITH ANY TOKEN (NFC/QR, merchant prices in local fiat, customer pays any token, settled USDC); home-screen portfolio widget; tokenized stocks in your pocket.
Help: builders Telegram (hackathon), Solana Mobile Discord, CoinGecko docs AI / support@coingecko.com.
Setup for Claude Code: npx skills add solana-mobile/solana-mobile-skills -g -y ; npx skills add coingecko/skills -g -y ; claude mcp add --transport http coingecko https://mcp.pro-api.coingecko.com/mcp ; claude mcp add --transport http coingecko-docs https://docs.coingecko.com/mcp
