# Sol Brief: Claude Code build brief
Long Tail hackathon (CoinGecko x Superteam), **Seeker Mobile Apps track**.
Source of truth for WHAT to build: `SEEKER_BRIEF_APP_CARD.md` (v4, approved by Joshua 8 Dec). Track rules: `SEEKER_TRACK_RULES.md`. If this brief and the card disagree, the card wins.
Deadline: **Tue 15 Dec 2026, 23:59 UTC.** Aim to submit Mon 14 Dec. Pawket (Consumer Apps) has priority: Sol Brief must never take time Pawket needs.

---

## 0. Read first
1. `SEEKER_BRIEF_APP_CARD.md` (whole file).
2. `SEEKER_TRACK_RULES.md` (requirements, submission, judging, "not considered" list).
3. Install the official skills and MCPs:
   ```
   npx skills add solana-mobile/solana-mobile-skills -g -y
   npx skills add coingecko/skills -g -y
   claude mcp add --transport http coingecko https://mcp.pro-api.coingecko.com/mcp
   claude mcp add --transport http coingecko-docs https://docs.coingecko.com/mcp
   ```
4. Check every endpoint path, param and response field below against the CoinGecko docs MCP before coding. Anything marked VERIFY is unconfirmed.

## 1. What Sol Brief is
"Sol Brief tells you what matters in Solana today, based on what you do, what you follow and what you hold, and only notifies you about what matters most to you."
- Built for the Seeker: native Android app with MWA and push notifications, not a web dashboard.
- No two people see the same feed.
- The product is the DECISION: what gets the one push, what stays in the feed, when to stay silent, and why.
- Close line: "Only Solana, and only what matters to you."
- Copy rule: say "notify" / "notification". Never "interrupt".

## 2. Hard rules (from the track; breaking any = not considered)
- Start from the official template: `npx solana-mobile@latest create` (Expo / React Native). MWA comes pre-wired; keep it.
- Native Android only. No web app, PWA, Bubblewrap or webshell.
- Wallet flow (connect + sign via MWA) must work when a judge installs the APK. Test with Fake Wallet AND a real wallet on the S25 Ultra.
- CoinGecko is the core, with "Data by CoinGecko API" attribution on every card or screen that shows its data.
- No API keys in the APK or the repo. Every CoinGecko call goes through our backend. `.env.example` only.
- Fresh repo, all code written during the hackathon. Do not copy code from Pawket, Caracal, Krait or anything else.
- Never claim an integration that isn't in the code. No fabricated results: demo replay data must be real recorded events with their original timestamps.
- Devnet for all Solana transactions.

## 3. Architecture
```
Android app (Expo RN, from template)
  ├─ MWA: sign-in (connect), sign memo tx
  ├─ Profile: follows, skills, region, remote pref, GitHub repo, (optional) Superteam username
  ├─ Feed: top card + quieter list, each with reasons
  └─ Push receiver: tap opens the exact card (deep link with eventId)
        │  HTTPS
Backend (Node/TS, small; host on a free tier, e.g. Render/Fly/Railway: pick one that stays up for judging)
  ├─ /coingecko/*   proxy (key server-side, cached)
  ├─ collectors     CoinGecko markets + pool liquidity events, Superteam listings, Solana jobs, npm registry
  ├─ events store   normalized events (SQLite or Postgres/Supabase free tier)
  ├─ ranker         per-user ranking, thresholds, one push per user per window, dedupe
  ├─ push sender    Expo push (FCM underneath)
  ├─ memo watcher   reads devnet memo txs, verifies signer = workspace maintainer
  └─ /replay        demo replay endpoint (fixed batch, replay clock)
```
Keep it small. One backend service, one DB, one push channel.

## 4. Data sources
### 4a. CoinGecko (core, deepest)
Analyst plan via the hackathon form: key CLAIMED (8 Dec). Pro API base URL with the key in the request header, server-side only.
- Prices / % moves: simple price or coins markets for the 3 starter tokens.
- OHLCV for the token detail sparkline.
- Pool data for the tracked pool of each starter token (onchain endpoints).
- **Pool liquidity events** for the tracked pools: withdrawal amount + transaction signature. This is the deepest card in the app and the demo. (Codex cited the docs page "pool-liquidity-events-contract-address"; VERIFY exact path, plan tier and response shape.)
- Token prices to value token-denominated bounty rewards.
- Cache everything server-side; respect the plan's rate limit.

### 4b. Superteam Earn
- Listings: `https://earn.superteam.fun/api/listings` and `/api/listings/details/<slug>` (bounties + projects). Use real deadline, reward and stated eligibility; show eligibility as "not specified" if the listing leaves it open.
- Profile import (SHOULD, after MUST works): public page `superteam.fun/earn/t/<username>` embeds `__NEXT_DATA__` with skills, subskills, location, private flag. Pre-fill skills + location only; user can edit; skip private profiles; no badges. Undocumented: cache, fail gracefully, manual path always works.

### 4c. Solana jobs
- `https://jobs.solana.com/jobs` (Getro). Page embeds `__NEXT_DATA__` → `props.pageProps.initialState.jobs.found` (20 per page, `total` ~438 on 8 Dec). Fields: id, title, organization.name, skills[], seniority, workMode, searchableLocations[], createdAt (unix s), url, compensation* when public.
- Fetch server-side a few times a day, paginate politely, cache. VERIFY the terms before shipping; if it breaks, fall back to Superteam "project" listings.
- Match on skills + region + remote. No deadline: rank on fit + freshness.

### 4d. Developer updates
- User pastes one public GitHub repo. Fetch root `package.json` via the GitHub contents API (unauthenticated is fine at our volume; cache).
- Watched packages (all 5): `@solana/kit`, `@solana/web3.js`, `@coral-xyz/anchor`, `@solana-mobile/mobile-wallet-adapter-protocol`, `@solana/spl-token`. Only those the repo declares count.
- npm registry `https://registry.npmjs.org/<pkg>` → latest stable version (ignore prereleases). Card when a newer stable MAJOR exists than the declared range.
- Wording: "Your repo declares @solana/kit ^2.1.0. A newer major (3.x) is available." Say "breaking" only if the release notes say so, and link them. package.json = declared range, not installed version.

## 5. Event model
```ts
type Event = {
  id: string;                 // stable, used for dedupe + memo reference
  type: 'price_move' | 'liquidity_withdrawal' | 'bounty' | 'job' | 'sdk_major';
  observedAt: string;         // ISO, original timestamp (kept in replay)
  subject: { token?: string; pool?: string; listingSlug?: string; jobId?: string; pkg?: string };
  evidence: { source: 'coingecko' | 'superteam' | 'solana_jobs' | 'npm'; txSignature?: string; amountUsd?: number; pctMove?: number; url?: string };
  deadline?: string;          // bounties
  requirements?: { skills?: string[]; region?: string[]; remote?: boolean; seniority?: string };
};
type MaintainerUpdate = { eventId: string; status: string; signer: string; txSignature: string; slot: number };
```

## 6. Ranking (the product)
Per user, per evaluation window:
1. **Threshold** per type. Price move must be material (start: |24h| >= 8% for followed tokens, tune). Withdrawal must be material relative to pool liquidity (start: >= 5% of pool TVL or a USD floor). Bounty/job must match at least one skill and the region/remote rule. SDK card only for declared packages.
2. **Score** qualifying events: explicit follow + CAPPED exposure (holding size helps but cannot win alone) + event size + freshness + deadline proximity (bounties) + fit (bounties/jobs).
3. **One push per user per window**, top event only, and only if it clears the bar. Allowed to send nothing.
4. **Dedupe**: an event that already pushed for a user never pushes again for them.
5. **Reasons, not scores**: every card shows why it won ("You follow JUP and this pool lost 7% of its liquidity in one tx") and one runner-up line ("The BONK move was bigger, but you don't hold BONK, so it stayed in your feed").
Keep the ranker a pure function: `rank(user, events, now) -> { push?: Event, feed: Event[], reasons }`. Unit-test it with the three demo profiles.

## 7. Solana
- **MWA connect is optional** (decided 11 Dec): only in the Holdings tab and on "Sign a team update". The app works fully without a wallet. Show the address with a copy button. Read devnet holdings if time allows (exposure input); the demo profiles cover the empty-wallet case.
- **Signed team update (MUST):** devnet tx with an SPL Memo instruction (program `Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH`, the default of @solana-program/memo 0.15; verified on devnet 11 Dec, tx `2d2C4jexUoaMwk1euX9AoK9QfYmYY2KmExJS7Ubrm64T2SJ7z6FeMTPBEVsyDfpERgG29a73AsR2gSeemqfvjzFw`) containing `solbrief:v1:<eventId>:<status>` where status is one of a short fixed list (e.g. "Planned migration", "Investigating", "Not us"). Signed via MWA.
- Backend memo watcher reads the tx, checks the signer is the registered maintainer of that demo workspace, then attaches the update to the original event card.
- Card shows two separate lines: **"What CoinGecko observed"** (amount, time, tx link) and **"What the maintainer said"** (status, signer, memo tx link).
- Judges get their own labelled sandbox workspace where their connected wallet becomes the maintainer, so they can sign without our keys.
- Fee: devnet SOL. **Drip (decided 11 Dec):** the backend sends a small devnet SOL amount from its own devnet-only wallet, so a judge never depends on the public faucet. When the connected wallet cannot cover a memo fee, the card offers one tap "Get devnet SOL". Limits: devnet only, a fixed small amount, only to wallets below a low balance, one drip per address per day and a daily total cap, all kept in D1. The drip wallet key is a Worker secret Joshua sets himself (`wrangler secret put DEVNET_DRIP_KEY`); it never appears in the repo, the app or chat, and holds devnet SOL only.

## 8. Push
- Expo push notifications (FCM underneath). Needs a Firebase project + `google-services.json` (not committed if it holds secrets; follow Expo docs).
- Tap → deep link `solbrief://event/<id>` → opens that exact card.
- Must work on a **release APK**, not just Expo Go.

## 9. Screens (keep few)
1. Holdings (MWA connect lives here, optional) → 2. Setup: tap-to-follow 3 starter tokens (one tracked pool each), skills, region, remote, optional repo, optional Superteam username → 3. **Feed**: top card + quieter list → 4. **Event card** detail (evidence, why it won, runner-up, maintainer update, attribution) → 5. Settings: switch demo profile, Demo replay, devnet SOL helper, notification test.
No swipe deck, no categories, no chat, no widgets (see CUT list in the card).

## 10. Demo profiles + Demo replay
- Three labelled profiles on one ranking engine: **Creator** (video skills, Nigeria), **Farmer** (follows JUP pool, holds BONK), **Developer** (repo declaring @solana/kit 2.x).
- **Demo replay** button: loads one recorded batch of FOUR real events: a material BONK move, a JUP pool withdrawal, a new video bounty, a new @solana/kit major. Original timestamps stay visible; deadlines and freshness use the replay clock so judges get the same result on any day.
- Expected result: Creator → bounty push; Farmer → withdrawal push; Developer → SDK card on top. Plus a quiet window that sends nothing.
- Record the batch from real data as early as possible (Day 2) and store it as a fixture with sources.

## 11. Build plan
- **Day 1 (go/no-go, do this FIRST):** template app → release APK installed on the S25 Ultra → one remote push opens the exact card → one successful devnet MWA memo signature. End of Day 1 decision: all three work = continue. Only push fails = consider Fill Review fallback. APK or MWA fails = stop and tell Joshua (protect Pawket).
- **Day 2:** backend + CoinGecko proxy + collectors (prices, pool liquidity events, Superteam listings, jobs, npm) + event store. Record the demo batch.
- **Day 3:** ranker + tests with the three profiles, feed + card screens with reasons, push per user per window, dedupe, memo watcher + maintainer line.
- **Day 4:** Demo replay, polish, attribution everywhere, README, screenshots, APK on a GitHub release, demo video. SHOULD items (Superteam import) only if all of this is done.

## 12. Submission checklist
- Public GitHub repo, `.env.example`, no keys in history.
- APK via GitHub release, tested by installing fresh on a second device or emulator with Fake Wallet.
- Demo video <= 3 min showing the wallet flow on Android (follow the card's demo script).
- README and GitHub release "How to install" (decided 11 Dec): Android Play Protect warns about an APK from an unknown developer, and on Samsung the real button is hidden: tapping OK cancels and ends on "App not installed". Show the exact taps with a screenshot ("More details" then "Install anyway"). Keep the app's permissions to what it uses (storage and overlay are blocked in app.json). For the final submission APK only (each build has a new hash), Joshua files a Play Protect appeal (https://support.google.com/googleplay/android-developer/contact/protectappeals) with its SHA-256; replies reportedly take weeks, so file it as soon as that APK exists. Solana dApp Store listing (pre-installed on Seeker, a judging bonus) only if Day 4 has room.
- README "For judges" section at the top: install the APK, use Fake Wallet or your wallet's testnet mode, no real funds move, the app only asks you to sign a devnet memo. Write each claim only once the code makes it true, and check it against every screen that can reach the wallet: the template's wallet demos (Tools tab) were removed on 11 Dec for this reason, and the event card's memo is the only signing path. Mention the one-tap devnet SOL top-up only after the drip is built and tested.
- README sections: setup, "How CoinGecko API is used", "How Solana Mobile is used", 2-4 screenshots/GIFs, what was built since 1 Dec (all of it, new repo).
- Name + one-line pitch, CoinGecko role, Solana use (MWA), team X handle: @jester_keri.
- "Data by CoinGecko API" visible on every screen with its data.

## 13. Open items for Joshua
- CoinGecko Analyst key: CLAIMED by Joshua (8 Dec). Goes in the backend .env only (COINGECKO_API_KEY); never in the app, repo or chat.
- Firebase project for FCM (Joshua's Google account).
- Backend host choice (free tier that stays up through judging).
- Check jobs.solana.com and Superteam profile terms; ask in the builders Telegram if needed.
- Domain / X handle check for "Sol Brief" before any logo work.
