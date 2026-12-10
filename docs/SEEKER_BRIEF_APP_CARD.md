# BRIEF CARD v4: Sol Brief - Long Tail, Seeker Mobile Apps
Status: v4 APPROVED by Joshua 8 Dec. Build brief: SOL_BRIEF_CLAUDE_CODE_HANDOFF.md. Pawket (Consumer Apps) comes first. v1/v2/v3 kept as *_superseded.md.

## One line
"Sol Brief tells you what matters in Solana today, based on what you do, what you follow and what you hold, and only notifies you about what matters most to you."

## Positioning (Joshua, 8 Dec)
**Sol Brief only cares about Solana.** Phantom, Crypto Dash, CoinStats and NS3 cover many chains, so Solana is one tab in a general crypto feed. Because Sol Brief is Solana-only it can know things they can't: Superteam Earn opportunities, Solana SDK releases, Solana pools via CoinGecko onchain data, and Seeker/MWA as the home it lives in. Being Solana-only isn't a moat by itself (checked 8 Dec: at least 6 Long Tail repos are called "SolScope", all Solana-only; the closest is github.com/aiyingliulang/solscope, a "plain-English market brief for the Solana ecosystem" web app in the Analytics track: generic top-250 market summary, no wallet, no personalisation, no notifications), so in the pitch, pair it with the ranking: "Only Solana, and only what matters to you."

**What sets Sol Brief apart (Joshua, 8 Dec):**
1. **Built for the Seeker:** a native app with MWA and push notifications, not a web dashboard.
2. **No two people see the same feed.** What you follow, what you hold, your skills and region and your repo decide what you see and what pushes. Show this in the demo: one event batch, three different results.
3. **Far more personalization and Solana features:** tracked pools and liquidity withdrawals, Superteam opportunities, Solana ecosystem jobs, Solana SDK release cards, MWA sign-in and wallet holdings, signed devnet team updates.

## The idea (Joshua + ChatGPT review, 7 Dec)
- A personal briefing for whatever someone does on Solana. One person can be a creator, farmer, developer and builder at once; no fixed roles.
- The product is the DECISION: what deserves a notification right now, what stays in the feed, and when to stay silent.
- Two kinds of signal in the hackathon build:
  1. **Market events (CoinGecko):** material price moves + actual liquidity removals on pools you follow or hold.
  2. **Opportunities (Superteam Earn listings API):** bounties/projects that fit your skills and region with real deadlines; CoinGecko values token-denominated rewards.
     **Jobs (Joshua, 8 Dec):** full-time and contract roles in the Solana ecosystem from jobs.solana.com (Solana's official job board, run on Getro; checked 8 Dec: 438 jobs). Each job carries title, company, skills, seniority, work mode (remote/on-site), locations, posted date and pay when public. Match on the user's skills + region + remote. Jobs have no deadline, so they rank on fit + freshness: a strong new match can win a push, the rest sit in the feed. Data is embedded in the page (20 per page, paginated), not a documented API: cache server-side, keep it light, VERIFY the terms and fall back to Superteam Earn "project" listings if it breaks.
2b. **Link your Superteam Earn profile (checked 7 Dec):** no OAuth / "Sign in with Superteam" and no documented public profile API (guessed /api/user, /api/profile, /api/talent paths all 404). Public profile pages (superteam.fun/earn/t/<username>) DO embed public data: name, skills + subskills, location, GitHub/X/LinkedIn/website, work preference, current employer, stats (participations, wins, total winnings), private flag. NO wallet address, so the wallet-match ownership idea does NOT work. Applied/saved listings are not public, so no "your application results" cards.
   Plan (v4): manual skills + region is the DEFAULT path and is built first. Import is a convenience on top: user types their Superteam username; app reads the public profile data only to PRE-FILL skills + location (user can edit); skip private profiles; no verification badge. Built after the manual path works; off the critical path. No "linked" GitHub badge (a matching link on a public profile proves nothing about ownership). Reading page data is undocumented and may change: keep a manual fallback; ask in the Superteam builders Telegram whether this use is OK / if an API is planned. Listings API (already used) gives bounties; all current listings are agentAccess=HUMAN_ONLY (irrelevant to us).
3. **Developer updates (Joshua, 7 Dec: at least one thing for devs):** plug in a public GitHub repo; the app reads package.json and watches a short list of Solana SDKs (@solana/kit, @solana/web3.js, @coral-xyz/anchor, @solana-mobile/mobile-wallet-adapter-protocol, @solana/spl-token). When a newer stable MAJOR is out than the range the repo declares, it creates a card: "Your repo declares @solana/kit ^2.1.0. A newer major (3.x) is available." Say "breaking" ONLY when the release notes say so (link them). Root package.json gives the declared range, not the installed version (lockfile = resolved); wording reflects that. All 5 packages stay watched (one npm registry call each, no real extra cost); Codex suggested kit only, kept 5 so the feature doesn't look thin. Source: npm registry versions + GitHub release notes link. Ranked by the same attention system (major > minor; packages you actually use only).
- Gap vs Phantom: Phantom does not match creators/builders with bounties or gigs. Superteam Earn and Nexusol are boards to scroll; Sol Brief tells you the one that fits and closes tomorrow.

## Ranking (ChatGPT's fix to our formula)
- Minimum urgency threshold per event type (a move or withdrawal must be material to qualify).
- Rank qualifying events by explicit follows + CAPPED exposure (big position does not automatically win) + event size + freshness + deadline (opportunities).
- At most ONE push PER USER per evaluation window. The same event never pushes twice across windows (dedupe by event ID). Allowed to send nothing when nothing clears the bar.
- Every card explains why it won AND what stayed in the feed ("This was the biggest headline, we left it there for you"), plus a plain-language reason one runner-up waited. Show reasons, not raw scores.

## Solana (required, not stretch)
- Mobile Wallet Adapter / Seeker Connect sign-in; holdings feed relevance and exposure.
- **Signed team update via devnet SPL Memo**: tx contains event ID + one status (e.g. "Planned migration"); app checks the signer is the registered maintainer of that demo workspace; update attaches to the original event card next to the CoinGecko evidence (tx signature). Card shows two separate lines: "What CoinGecko observed" and "What the maintainer said". Judges act as maintainer in their own labelled sandbox.

## CoinGecko (core)
Prices + % moves, OHLCV, pool liquidity events (Analyst plan; claim key by 12 Dec), pool data, token prices to value bounty rewards. Backend proxy only. "Data by Coingecko API" on cards.
**Biggest judging risk (Codex):** CoinGecko looking like one tab in a three-source feed. Fix: the liquidity withdrawal is the deepest card and gets the most demo time: withdrawal amount + original tx signature (from the pool liquidity events endpoint), why it outranked the bigger BONK price headline for the farmer, and what changed after the judge signed.

## Scope (~4 days)
MUST: official template + MWA; manual skills + region (default) for opportunities; developer card: one public GitHub repo -> root package.json -> 5 watched Solana SDKs -> newer major release card (npm registry; ~half a day); tap-to-follow (3 starter tokens, one tracked pool each); wallet holdings read (if early) + THREE labelled demo profiles (creator, farmer, developer) on one ranking engine so ranking is reproducible with an empty devnet wallet; market events (price move + liquidity removal) + opportunities (Superteam Earn bounties/projects + Solana jobs); ranking with thresholds, capped exposure, one push per window, silent windows; top card + short list of quieter events with reasons; one push channel; signed SPL Memo update; "Demo replay" button for judges (original event timestamps visible; deadlines + freshness use the replay clock, so judges get the same result on any day).
SHOULD (after MUST works): Superteam username import to pre-fill skills/location.
CUT for submission: Cargo.toml / Rust crates, private repos, security advisories, network upgrades (roadmap); custom swipe deck (CryptoSwipe already does swipe-to-follow; tap-to-follow is enough), categories, trending discovery, arbitrary pools, currency conversion, safety flags, holder analytics, scheduled morning/evening digests, AI chat, a general SDK/news feed (only the repo-matched release card ships), widgets, SKR perks (mention only).
ROADMAP: Rust crates + security advisories + network upgrades for devs, grants, airdrops, more sources, widget, Pro tier.

## Demo (3 min)
0:00 Three demo profiles on the same event batch: a CREATOR (video skills, Nigeria), a FARMER (uses a JUP pool, holds BONK) and a DEVELOPER (repo plugged in, uses @solana/kit 2.x).
0:35 Demo replay of one batch with FOUR events: a material BONK move, a JUP pool withdrawal, a new video bounty closing tomorrow, a new @solana/kit major. One phone (S25): live push as the creator (bounty), then live push as the farmer (withdrawal, the deepest card: tx signature, why it beat the bigger BONK headline). Switch to the developer profile to show the SDK card won there. Each shows why it won and why a runner-up waited.
1:30 Replay a quiet window: feed updates, nobody gets a notification.
2:15 Judge signs a team update (MWA, devnet memo); the withdrawal card gains the signed context next to the original transaction.
Close: "Only Solana, and only what matters to you."

## Day 1 go/no-go
Installed release APK on S25 Ultra: remote push -> opens exact card -> successful devnet MWA signature. If not by end of day 1: fall back to Fill Review or drop the second entry. Note: Fill Review only helps if PUSH is the blocker. If the release APK or MWA is the blocker, Fill Review inherits it: drop the second entry and protect Pawket's time.

## Competitors to stay clear of
Phantom (feed + notifications), Crypto Dash (alerts, morning brief), CoinStats (alerts + team updates in news), NS3 (AI-ranked crypto news), CryptoSwipe (swipe to follow). All of these are multi-chain or general crypto; Sol Brief is Solana-only (see Positioning). Our defensible claim: Solana-only, holdings-aware, capped ranking that explains why one notification won over another, plus opportunities that fit you, plus signed team context.

## Name (decided 7 Dec)
**Sol Brief.** Note: an unrelated iPhone app "SolBrief: Costa del Sol News" (Spanish local news) exists; fine for the hackathon, revisit before store launch. Avoid "Solana" in the name (trademark); use "for Solana" in copy if needed. Check domain + X handle before logo work. Also in this hackathon: "SolScope: Solana Long-Tail Radar" (different product; no clash with Sol Brief).
