<p align="center"><a href="https://github.com/jesterkeri/solbrief/releases/latest"><img src=".github/assets/banner.png" alt="Sol Brief: your Solana day, ranked for you. The app showing JUP down 11.2% as Today's one." width="100%"></a></p>

<h1 align="center">Sol Brief</h1>

<p align="center"><b>Your Solana day, ranked for you: one thing that matters, with the evidence.</b><br>
A native Android app that reads CoinGecko market and liquidity data, Superteam Earn opportunities and Solana SDK releases, ranks them against the tokens you follow, the work you do and the SDKs you use, and lets you sign a response on Solana devnet with Mobile Wallet Adapter.</p>

<p align="center"><b><a href="https://github.com/jesterkeri/solbrief/releases/latest">Download the APK</a> · <a href="https://youtu.be/aicA2ZQJ6ps">Demo video</a> · <a href="https://x.com/solbrief">X: @solbrief</a> · <a href="#try-it-in-five-minutes">Try it in five minutes</a> · <a href="https://solbrief-backend.jesterkeri.workers.dev/health">Live backend</a> · <a href="https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500">Live ranked brief (JSON)</a></b></p>

Sol Brief tells you the one thing happening on Solana right now that matters most to you. In setup you say which tokens you follow, what work you do, your region and which SDKs your repo uses; a ranking engine reads what [CoinGecko](#how-the-coingecko-api-is-used) observed (price moves and liquidity pulled from pools you care about), new [Superteam Earn](https://superteam.fun/earn) bounties, projects and hackathons, and new major releases of five Solana SDKs. Each time your brief refreshes it picks at most one event as **Today's one**, says in plain words why it won and what waited, and keeps the rest in your feed. The engine also weighs token holdings: the backend API takes them (`hold=SYM:usd`) and the Demo replay shows them at work, but app setup does not ask for them yet. On any market event you can sign a short note from your wallet through [Mobile Wallet Adapter](#how-solana-mobile-is-used), sent as an SPL Memo on devnet.

**Built for** Long Tail · [Seeker Mobile Apps with CoinGecko Data](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data) (Solana Mobile × CoinGecko × Superteam). [How it meets the track ↓](#how-sol-brief-meets-the-track)

## At a glance

| | |
|---|---|
| **What it is** | A native Android app (Expo, React Native) plus a Cloudflare Worker that collects and ranks events. Started from the official `expo-kit-wallet` template ([first commit](https://github.com/jesterkeri/solbrief/commit/d5bf8cc)). |
| **Who it's for** | Anyone who does more than one thing on Solana: follows tokens, takes bounties, ships code. Different profiles get different briefs from the same events. |
| **Data** | CoinGecko `/simple/price` and onchain `liquidity_events` ([prices.ts:57](backend/src/collectors/prices.ts#L57), [liquidity.ts:122](backend/src/collectors/liquidity.ts#L122)); Superteam Earn listings and hackathons ([superteam.ts](backend/src/collectors/superteam.ts)); npm registry for SDK majors ([npm.ts](backend/src/collectors/npm.ts)). |
| **The decision** | One ranking function that gives the same answer for the same profile, events and time: thresholds per event type, follows beat holdings, exposure is capped, deadlines and freshness count, at most one pick ([ranker.ts:379](backend/src/ranker.ts#L379)). |
| **Wallet** | Connect with Mobile Wallet Adapter; sign and send a devnet SPL Memo `solbrief:v1:<eventId>:<status>` ([execute-wallet-sign-and-send-transaction.tsx:43](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx#L43)). |
| **Seeker** | Shows your `.skr` domain ([use-get-primary-skr-domain.ts:9](app/src/features/wallet/data-access/use-get-primary-skr-domain.ts#L9)) and a "Seeker verified" chip when the wallet holds the Seeker Genesis Token ([use-has-seeker-genesis-token.ts:9](app/src/features/wallet/data-access/use-has-seeker-genesis-token.ts#L9)). |
| **Keys** | The CoinGecko key is a Worker secret ([coingecko.ts:19](backend/src/coingecko.ts#L19)). The app never holds it: for the brief and all CoinGecko data it calls only our own backend, `GET /brief` ([brief-api.ts:47](app/src/features/brief/data/brief-api.ts#L47)), `GET /coingecko/price` ([prices-api.ts:13](app/src/features/brief/data/prices-api.ts#L13)), `GET /coingecko/trending`, `GET /coingecko/movers` and `GET /discover` for the Discover tab ([discover-api.ts](app/src/features/brief/data/discover-api.ts)), `GET /events?id=` for an event your brief does not hold, and for the token checker `GET /coingecko/search`, `token`, `tokeninfo`, `chart`, `holders` and `holderchart` ([token-api.ts:62](app/src/features/token/data/token-api.ts#L62)). Alerts also use our `/devices`, whenever they are turned on or off and to keep your answers current while they are on, and Expo's push service for this phone's push token ([alerts.ts](app/src/features/brief/push/alerts.ts)). |
| **Proof** | Live collectors since 14 Dec 2026 ([/health](https://solbrief-backend.jesterkeri.workers.dev/health)); 1745 backend and app tests pass in [CI](.github/workflows/ci.yml) (2 skipped), with no network and no secrets. |
| **Size** | About 14,500 lines of TypeScript, plus about 37,000 lines of tests. First commit 10 Dec 2026. |
| **Try it** | Install the APK, go through the short setup (a wallet is optional there), open **Settings → Demo replay**, pick a person, then sign a note on the withdrawal card. |

**Reviewing with an AI assistant?** Give it this README. Claims link to the code that does them. [Everything Sol Brief does](#everything-sol-brief-does) and [Under the hood](#under-the-hood) are the full reference, and the [code map](#code-map) says where each piece lives.

**On an Android phone, 15 Dec 2026.** Prices in the first two are live, with data [powered by CoinGecko](https://www.coingecko.com/en/api). The last one is Demo replay, which uses sample events and says so on the card.

| The brief | Why it won | Work that fits | Demo replay |
|---|---|---|---|
| <img src=".github/assets/shot-brief.jpg" width="200" alt="Brief screen: WIF is down 12.1% leads as Today's one, with live JUP and SOL prices below"> | <img src=".github/assets/shot-evidence.jpg" width="200" alt="Evidence screen: why WIF's 12.1% fall won, and that its 9.4% fall waited"> | <img src=".github/assets/shot-opportunity.jpg" width="200" alt="A 5,000 USDC Superteam Earn bounty, with the skills it matched and its deadline"> | <img src=".github/assets/shot-replay.jpg" width="200" alt="Demo replay for a developer: Solana Kit 3.0 is out, marked Sample"> |

## The problem

Someone active on Solana watches several things at once: the tokens they hold and follow, the pools those tokens trade in, the bounties and projects that fit their skills, and the SDKs their code depends on. Today that means a price app with alerts on every token, a scroll through Superteam Earn, and release pages checked by hand. Price alerts fire on every move of every token you hold, so the one that matters (liquidity pulled from a pool you follow, a bounty for your skill that closes tomorrow) arrives looking exactly like the noise, or never arrives because no app watches that kind of event for you. Nothing decides, for one person, which single thing today deserves their attention and says why.

## The idea

Sol Brief makes that decision. Every event is scored against your profile by the same rules, and the app shows one winner with its reasons, then the rest of your brief in order, each with its own reasons. The person's job shrinks to reading one card.

**One batch of events, four people, four different results.** The Demo replay ranks one fixed batch of four sample events from 11 Dec with the real engine on a fixed clock (14:05 UTC, 11 Dec), so a judge gets the same answer on any day ([brief.ts:81](backend/src/brief.ts#L81)). These results come from the live backend, in the words the app shows (the app rewords the backend's alert wording for the runner-up, [describe-event.ts:134](app/src/features/brief/data/describe-event.ts#L134)):

| Person | Today's one | Why, as the app says it | What waited, as the app says it |
|---|---|---|---|
| Follows JUP, holds BONK | $1.2M pulled from the SHACK / JUP pool | "You follow JUP." "$1,200,000 was withdrawn from the SHACK / JUP pool in one transaction." | "BONK's 18% rise is something you only hold and do not follow, so it was not picked as today's one." |
| Video skills, Nigeria | Video bounty, 1,500 USDC | "This opportunity matches your skills: Video." "It is listed for your region." "It closes in 20 hours." | |
| Repo uses `@solana/kit` 2.x | Solana Kit 3.0 is out | "Your repo declares @solana/kit 2.x." "A newer major, 3.x, is available." | |
| A quiet day | Nothing | "No event in this sample fits this person." Nothing is picked, so nothing would be sent. | |

Check it yourself: [JUP and BONK](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500) · [Video, Nigeria](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&skill=Video&region=Nigeria) · [Kit 2.x](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&pkg=%40solana%2Fkit%3A2) · [quiet](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1).

**The same engine on a real day.** On 15 Dec 2026 JUP fell hard, and a follower of JUP had three CoinGecko readings that crossed the 8% line. This is how the live backend ranked them at 18:15 UTC, with the points worked out from the rules in [ranker.ts](backend/src/ranker.ts#L23-L55):

| CoinGecko reading | Follows JUP | Size of the move | Freshness | Total | Result |
|---|---|---|---|---|---|
| JUP -11.2%, 06:14 UTC | 40 | 19.5 | 5.0 | **64.5** | **Today's one** |
| JUP -8.3%, 15:14 UTC | 40 | 13.2 | 8.7 | 61.9 | Waited |
| JUP -9.7%, 00:29 UTC | 40 | 16.2 | 2.6 | 58.8 | Waited |

The newest reading did not win just for being new, and the app said why: "JUP fell 11.2% in 24 hours." The stored event is [public](https://solbrief-backend.jesterkeri.workers.dev/events?id=pm_7f673968921bc47e03ba875ccf2b083a).

The liquidity withdrawal is the deepest card. CoinGecko's onchain `liquidity_events` endpoint gives the amount and the original transaction, so the card shows **what CoinGecko observed**, a link to the transaction on Solscan ([describe-event.ts:237](app/src/features/brief/data/describe-event.ts#L237)), **what we don't know** (who withdrew, and why), and a **Team response** card where you sign a note from your wallet on devnet.

## Demo video

<a href="https://youtu.be/aicA2ZQJ6ps"><img src=".github/assets/demo-cover.jpg" alt="Play the Sol Brief demo video, 1 minute 26 seconds" width="640"></a>

[Watch it on YouTube](https://youtu.be/aicA2ZQJ6ps) (1:26), recorded on an Android phone on 15 Dec 2026 with version 1.0.0. Some waits are cut. The home card swipe came after it, in 1.0.1.

| Time | What you see |
|---|---|
| [0:09](https://youtu.be/aicA2ZQJ6ps?t=9) | Connecting Phantom through Mobile Wallet Adapter, then choosing tokens, work and SDKs |
| [0:19](https://youtu.be/aicA2ZQJ6ps?t=19) | The live brief: WIF's 12.1% fall is Today's one, with live CoinGecko prices under it |
| [0:29](https://youtu.be/aicA2ZQJ6ps?t=29) | Why it won, what waited, and the same token on CoinGecko |
| [0:41](https://youtu.be/aicA2ZQJ6ps?t=41) | Superteam Earn bounties that match the skills |
| [0:49](https://youtu.be/aicA2ZQJ6ps?t=49) | Where a note is signed, and the wallet's devnet activity. The signing itself is described, not shown; step 4 below does it |
| [1:01](https://youtu.be/aicA2ZQJ6ps?t=61) | Demo replay for a developer, then for a quiet day |
| [1:16](https://youtu.be/aicA2ZQJ6ps?t=76) | A real alert that reached the phone at 20:10 |

## Try it in five minutes

1. Install the APK from the [latest release](https://github.com/jesterkeri/solbrief/releases/latest) on an Android phone or emulator. If Play Protect warns about an unknown developer, tap **More details**, then **Install anyway**. Any MWA wallet works; on an emulator use the mock wallet from Solana Mobile's [development setup](https://docs.solanamobile.com/get-started/development-setup).
2. Go through the setup: connect a wallet or tap **Continue without a wallet**, tick what to watch, and end with **See my brief**. Then open **Settings → Demo replay**, pick **Tokens and assets**, and tap **Start replay**. The JUP withdrawal is Today's one, and BONK waits with its reason.
3. Tap **See the evidence**. Read *Why this is your one*, *What waited* and *What we don't know*.
4. In **Team response**, tap **Connect wallet** if you skipped it in setup, approve in your wallet (Phantom says it cannot verify the app's identity, see [Honest limits](#honest-limits)), then tap **Planned migration**. Your wallet signs and sends a devnet SPL Memo; the card shows **Update signed** and the transaction opens in the explorer. No tokens move; the wallet pays the devnet fee, so the account needs a little devnet SOL.
5. Back in Demo replay, try the other three people. Then **Exit replay** to see your own live brief. A live CoinGecko event reaches it only when a token you follow moves 8% or more in 24 hours or a tracked pool loses $25,000 or more in one transaction, so on a calm day the live brief holds opportunities and SDK releases, or nothing.

## How it works

```mermaid
flowchart LR
  subgraph Sources
    CG["CoinGecko API<br/>/simple/price<br/>onchain liquidity_events"]
    ST["Superteam Earn<br/>listings, hackathons"]
    NPM["npm registry<br/>5 Solana SDKs"]
  end
  subgraph Worker["Cloudflare Worker"]
    T["Ticker<br/>(Durable Object alarm, every 5 min)"] --> C["Collectors"]
    C --> D1[("D1: events")]
    D1 --> R["rank(): one pure function"]
    R --> B["GET /brief"]
    R --> S["Push sender<br/>(phones with alerts on)"]
  end
  CG --> C
  ST --> C
  NPM --> C
  subgraph Phone["Android app"]
    P["Profile on the phone<br/>(MMKV)"] -->|query string| B
    B --> F["Feed: Today's one + the rest"]
    F --> E["Event card + evidence"]
    S -->|Expo push| E
    E -->|Mobile Wallet Adapter| M["devnet SPL Memo"]
  end
```

Your profile lives on the phone and travels in the query of `GET /brief`, which stores nothing. Only if you turn on alerts does the backend keep something: this phone's push token and the answers the ranker uses, never your name ([profile.ts](app/src/features/brief/data/profile.ts), [devices.ts](backend/src/devices.ts)). Turning alerts off deletes the answers; the list of alerts already sent (push token, event id, time) stays, so none is sent to that token twice, and so does the push token with the number of its last request, so a late request does not turn them back on (that number is kept for every phone with alerts on and for the last 500 without; [0004_push.sql](backend/migrations/0004_push.sql)).

| Built on | What it does here | Where |
|---|---|---|
| CoinGecko API (Analyst plan) | Prices and 24 h moves; liquidity removed from tracked pools, with the transaction | [prices.ts](backend/src/collectors/prices.ts), [liquidity.ts](backend/src/collectors/liquidity.ts), [coingecko.ts](backend/src/coingecko.ts) |
| Mobile Wallet Adapter | Connect, then sign and send the memo transaction | [app-providers.tsx:38](app/src/features/core/data-access/app-providers.tsx#L38), [brief-team-response.tsx](app/src/features/brief/brief-team-response.tsx) |
| Solana Kit + `@solana-program/memo` | Builds the v0 memo transaction, wallet as fee payer | [execute-wallet-sign-and-send-transaction.tsx](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx) |
| `@solana-mobile/skr-domain`, `@solana-mobile/skr-genesis-token` | `.skr` name and Seeker verified chip on the wallet screen | [wallet/data-access](app/src/features/wallet/data-access) |
| Expo Notifications | The alert itself, this phone's push token, and tap-to-open-event deep link | [push](app/src/features/brief/push) |
| Cloudflare Workers, D1, Durable Objects | Backend, storage, the 5-minute collector schedule | [index.ts](backend/src/index.ts), [ticker.ts](backend/src/ticker.ts), [migrations](backend/migrations) |

## Why it is built this way

**One pick, not a list.** A feed of every price move is what people already have, and it is the reason the important alert gets missed. Each brief picks at most one event, called Today's one, and says why it beat the others. The brief is ranked again on every refresh, so the pick can change during the day as new events arrive, and when nothing clears the bar there is no pick at all. The other events that match your profile stay in the feed, in order and up to the brief's limit of 30, under *Also in your brief* (or *What happened* when there is no pick); they simply do not compete for the top.

**Following counts for more than holding.** People hold tokens they never chose: airdrops, leftovers, dust. Following a token is a deliberate signal that you care about it, so a followed token earns 40 points and a held one adds at most 15, reached at $1,000. That cap means a large position cannot push an event to the top on its own, and an event about a token you only hold is shown in your feed but never picked as Today's one.

**Liquidity leaving a pool can matter more than a bigger price headline.** A price move tells you something already happened. Liquidity pulled from a pool you follow is a signal about the market you trade in, and on live events CoinGecko's onchain `liquidity_events` endpoint gives the amount and the transaction, so the claim is checkable (the Demo replay's amount is sample data, with no transaction). In the Demo replay, $1.2M leaving a JUP pool beats BONK's 18% rise for someone who follows JUP and only holds BONK.

**Every item explains itself in words.** Scores stay inside the engine. The app shows sentences built at the moment each event was scored ("You follow JUP.", "It closes in 20 hours."), plus a short *What we don't know* on market events, because a withdrawal does not tell you who made it or why.

**The API key never reaches the phone.** CoinGecko is called only by a small Cloudflare Worker that holds the key as a secret. The app gets the brief and all CoinGecko data from that Worker, never from CoinGecko: `GET /brief` for the brief, `GET /coingecko/price` for the prices of the tokens you follow, `GET /coingecko/trending`, `GET /coingecko/movers` and `GET /discover` for the Discover tab, `GET /events?id=` for an event page your loaded brief does not cover, and `/devices` when you turn alerts on or off and, while they are on, when the app starts, comes back to the front, stays open or your answers change. Turning alerts on also asks Expo's push service for this phone's push token, and alerts are delivered through Expo and Firebase. The wallet features talk to Solana RPC directly, with no key.

**A response is a signed statement, not a payment.** On a market event's Team response card, the connected wallet signs a one-line SPL Memo on devnet, such as `solbrief:v1:<eventId>:planned_migration`. No tokens move, the statement is tied to the exact event, and a judge can try it for free with devnet SOL. This build does not check that the wallet belongs to the team, and the card says so.

**A fixed replay so judges see the same thing.** Live data depends on the day. The Demo replay runs the real engine on a fixed batch of four sample events at a fixed time, so the same person gets the same result on any day, and every sample card and page is labelled as one.

## How the CoinGecko API is used

CoinGecko is where every market event comes from; without it the brief has no tokens, no pools and no withdrawals.

- **Price moves.** Every 15 minutes the Worker calls `/simple/price` once for twelve tokens ([config.ts:76](backend/src/config.ts#L76)) with 24 h change ([prices.ts:57](backend/src/collectors/prices.ts#L57)) and stores valid readings as `price_move` events without applying any threshold: one per token, per 6-hour window and per 4-point move bucket, keeping the first reading in each ([prices.ts:19](backend/src/collectors/prices.ts#L19)), so a calm token adds about one row per window. Only a move of at least 8% can be ranked ([ranker.ts:166](backend/src/ranker.ts#L166)).
- **Prices now.** *Your tokens now* in the brief shows the price and 24 h move of each token you follow, each with the time it was read ([token-prices.tsx](app/src/features/brief/ui/token-prices.tsx)). The app asks our backend for all twelve at once, and any allowed request is answered from that one cached list, so all phones together cost about one CoinGecko call a minute; a lease in D1 lets one Worker instance at a time refresh it, so a burst of requests still makes one call ([proxy.ts:420](backend/src/proxy.ts#L420)). A token with no usable price says "No price right now", and a price over an hour old says so in its own row.
- **Discover.** The Discover tab lists Solana's trending pools (`/onchain/networks/solana/trending_pools`) and the biggest 24 h movers of the Solana ecosystem category (`/coins/markets`), both through two parameter-free routes of our backend, cached for five minutes, with the credit beside each. Both work on every paid plan. Tapping a trending pool opens the token checker on that pool's base token, as CoinGecko names it ([discover-api.ts](app/src/features/brief/data/discover-api.ts)); a pool whose base token is not a Solana address is listed but cannot be tapped. Each visit to the token checker starts on the token it was opened with, or empty, never on one searched on an earlier visit ([token.tsx](app/src/app/token.tsx)). A list that cannot load says so, and the other sections stay. Its other three lists are what the backend stored, read each on its own by `GET /discover` ([discover.ts](backend/src/discover.ts)): open bounties and hackathons (Superteam's and verified web finds), Superteam projects as jobs, and recent SDK versions: each newly found major of a watched package, as the exact version we saw, when npm says it was published in the last 30 days ("Solana Kit 12.1.0, Released 3 Dec"). A listing with no deadline counts as open for 14 days after we first found it. A version whose publish date npm did not give stays in the brief and is left out of Discover. The tab refreshes every five minutes while it is the one in front, and not while another tab is.
- **Liquidity withdrawals.** Every 15 minutes it calls `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove` on one tracked pool each for JUP, BONK and SOL ([liquidity.ts:122](backend/src/collectors/liquidity.ts#L122)) reads the first page of 50 rows and keeps one event per transaction, with the USD amount and signature; a transaction with an unreadable row is skipped rather than stored with a partial amount. No threshold is applied when storing; a withdrawal of at least $25,000 qualifies for ranking ([ranker.ts:25](backend/src/ranker.ts#L25)).
- **Ranking input.** These events compete with opportunities and SDK releases in the same `rank()` call, so CoinGecko data decides what wins for a holder or follower.
- **Token checker.** Any Solana token, by name, symbol or pasted address ([token-feature-check.tsx](app/src/features/token/token-feature-check.tsx)). The Worker answers it from six onchain endpoints and nothing else ([proxy.ts:13-26](backend/src/proxy.ts#L13)): `search/pools` to find the token and to look for other tokens using its name, `tokens/{address}?include=top_pools` for price, liquidity and pools, `tokens/{address}/info` for mint and freeze authority, the honeypot flag, launchpad state and holder share, `pools/{pool}/ohlcv/hour` for 4-hour candles over 7 days, and `top_holders` and `holders_chart` for the 10 biggest wallets and 30 days of holder counts. The last two need CoinGecko's Analyst plan or above; when the key's plan refuses them, the Worker remembers that for an hour and the app says "Not available on Sol Brief's current CoinGecko plan" instead of an error. Because these routes take any token, their calls to CoinGecko share one budget of 30 a minute and 3,000 a day across all phones ([proxy.ts:78](backend/src/proxy.ts#L78)); past it the app shows a "busy" error with **Try again**.
- **Key safety.** The Pro API key is the Worker secret `COINGECKO_API_KEY`, sent only as the `x-cg-pro-api-key` header from the Worker ([coingecko.ts:19](backend/src/coingecko.ts#L19)). `/health` reports only whether it is set. No key is in the APK or the repo.
- **Attribution.** Following [CoinGecko's attribution guide](https://brand.coingecko.com/resources/attribution-guide), the app credits live CoinGecko data as "Powered by CoinGecko API", a link to [coingecko.com/en/api](https://www.coingecko.com/en/api/) ([coingecko-credit.tsx](app/src/features/brief/ui/coingecko-credit.tsx), text and link in [describe-event.ts:161-162](app/src/features/brief/data/describe-event.ts#L162)). It sits beside the data it credits: under every live CoinGecko card in the feed ([brief-feature-feed.tsx:141](app/src/features/brief/brief-feature-feed.tsx#L141)); right under the prices in *Your tokens now* ([token-prices.tsx:119](app/src/features/brief/ui/token-prices.tsx#L119)); under the details of a live CoinGecko event page ([brief-feature-event.tsx:213](app/src/features/brief/brief-feature-event.tsx#L213)); in the *What waited* box when that line describes a CoinGecko event ([brief-feature-event.tsx:183](app/src/features/brief/brief-feature-event.tsx#L183)); and in Settings beside the other sources ([settings-feature-entry.tsx:76](app/src/features/settings/settings-feature-entry.tsx#L76)). Live Superteam and npm events keep their own source line, so CoinGecko is never credited for another provider's data. Demo replay events are fixed samples, not CoinGecko responses, so they carry no credit and their pages say "Sample event for Demo replay, not live data" instead ([brief-feature-event.tsx:216](app/src/features/brief/brief-feature-event.tsx#L216)).

## How Solana Mobile is used

- **Official template.** The app was scaffolded with `npx solana-mobile@latest create` from the `expo-kit-wallet` template, which wires in Mobile Wallet Adapter ([first commit](https://github.com/jesterkeri/solbrief/commit/d5bf8cc)).
- **Connect.** `MobileWalletProvider` from `@wallet-ui/react-native-kit` with the identity *Sol Brief* ([app-providers.tsx:38](app/src/features/core/data-access/app-providers.tsx#L38)). The Wallet tab shows the account, devnet balance and recent transactions with explorer links.
- **Sign.** The Team response card checks the cluster really is devnet by its genesis hash ([devnet.ts](app/src/features/brief/devnet.ts)), builds a v0 transaction with one SPL Memo, `solbrief:v1:<eventId>:<status>` ([solbrief-memo.ts](app/src/features/brief/memo/solbrief-memo.ts)), checks the balance covers the fee, and calls `signAndSendTransactionMessageWithSigners` ([execute-wallet-sign-and-send-transaction.tsx:60](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx#L60)). The signature opens in the explorer.
- **Seeker.** On a Seeker the account card shows the wallet's `.skr` domain and a **Seeker verified** chip when it holds the Seeker Genesis Token, both read from mainnet.
- **Built for a phone.** A brief like this belongs in a notification. Turn on alerts and the backend runs the same ranking for your phone, up to three times an hour, and sends the one event it picks: at most one alert every 30 minutes, never the same event twice, and none when nothing clears the bar. That holds when Expo gives the phone a new push token while alerts are on; a reinstalled app, or a token that changed while alerts were off, counts as a new phone. Because an event already sent is skipped, an alert can be about another event than the one at the top of your brief, and its page says the two can differ ([push.ts](backend/src/push.ts), [alerts.ts](app/src/features/brief/push/alerts.ts)). Tapping it opens that event's page, from a cold start or a running app ([use-notification-deep-link.ts](app/src/features/brief/push/use-notification-deep-link.ts)); the page asks for your current brief and for that one stored event at the same time, so it also opens an event your brief no longer has; one the backend does not have either shows a not-found page, and a failed read shows the error with **Try again** ([use-brief-event.ts](app/src/features/brief/data/use-brief-event.ts)).

## Everything Sol Brief does

<details>
<summary><b>The app</b>: tabs, screens and states</summary>

Expo Router tabs in [app/src/app](app/src/app): **Brief**, **Discover**, **Wallet**, **Settings**, plus two hidden routes: an event and the token checker.

| Screen | What you see and do | File |
|---|---|---|
| Setup | Connect a wallet or go on without one, how it works, your name, what to watch (Tokens and assets, Work and opportunities, Developer updates), up to 3 of 12 tokens (JUP, BONK, SOL, SKR, PENGU, WIF, PYTH, JTO, RAY, ORCA, RENDER, HNT; pulled liquidity is watched for the first three), 10 skills, 28 regions, 5 SDKs with your major version. Stored on the phone; the server keeps the answers only while alerts are on. | [brief-feature-setup.tsx](app/src/features/brief/brief-feature-setup.tsx), [profile.ts](app/src/features/brief/data/profile.ts) |
| Your brief | *Today's one* with **See the evidence**, as the front card of a deck: swipe it, or tap the arrow, to go through the rest of your brief. Then *Your tokens now* (live CoinGecko prices of the tokens you follow), then *Also in your brief* (*What happened* when nothing was picked). Loading, error with **Try again**, and empty states ("Nothing needed you today"). Live briefs refresh on pull and every 5 minutes. | [brief-feature-feed.tsx](app/src/features/brief/brief-feature-feed.tsx), [deck.tsx](app/src/features/brief/ui/deck.tsx) |
| Event | *Why this is your one*, *What waited*, *Details*, *What we don't know*, the Team response card, evidence links (Solscan, CoinGecko, the listing, the release). | [brief-feature-event.tsx](app/src/features/brief/brief-feature-event.tsx), [describe-event.ts](app/src/features/brief/data/describe-event.ts) |
| Token checker | Search by name or symbol, or paste an address. A verdict line, then each warning sign: mint authority, freeze authority, honeypot flag, holder concentration, launchpad state, liquidity, pool age, buyers against sellers, and look-alike names. Then the last 7 days (price line with its high marked, 24 h volume against an average day; a pool younger than a week is described by the days it has) and holders (30-day count and the 10 biggest wallets). Opened from **Check a token before you buy** under *Your tokens now*. | [token-feature-check.tsx](app/src/features/token/token-feature-check.tsx), [token-report.ts](app/src/features/token/data/token-report.ts) |
| Demo replay | The fixed batch (08:30 Solana Kit 3.0, 09:15 video bounty, 11:40 BONK +18%, 14:02 $1.2M pulled from a JUP pool) and four people to replay it for. | [brief-feature-replay.tsx](app/src/features/brief/brief-feature-replay.tsx) |
| Wallet | Connect, account with `.skr` name and Seeker chip, balance, activity grouped by date with explorer links. | [wallet](app/src/features/wallet) |
| Settings | Alerts on or off, Demo replay, start setup again (Cancel keeps your answers), cluster and RPC URL, notification test (gets this phone's push token), theme. | [settings-feature-entry.tsx](app/src/features/settings/settings-feature-entry.tsx) |

</details>

<details>
<summary><b>Event types</b>: what qualifies, and from where</summary>

| Type | Source | Qualifies when | Collector |
|---|---|---|---|
| `price_move` | CoinGecko `/simple/price` | Stored without a threshold (first reading per token, 6-hour window and 4-point move bucket); ranked when the 24 h move is 8% or more, on a token you follow (a token you only hold is shown but never picked) | [prices.ts](backend/src/collectors/prices.ts) |
| `liquidity_withdrawal` | CoinGecko onchain `liquidity_events` | Usable removals on the first page of 50 rows are stored without a threshold; ranked when $25,000 or more left in one transaction, from a tracked pool of a token you follow (held only: shown, never picked) | [liquidity.ts](backend/src/collectors/liquidity.ts) |
| `opportunity` | Superteam Earn listings and hackathons | Your skill and region match, deadline not passed | [superteam.ts](backend/src/collectors/superteam.ts) |
| `sdk_major` | npm registry | A newer stable major than the one you declared, for `@solana/kit`, `@solana/web3.js`, `@coral-xyz/anchor`, `@solana-mobile/mobile-wallet-adapter-protocol`, `@solana/spl-token` | [npm.ts](backend/src/collectors/npm.ts), [config.ts](backend/src/config.ts) |

Tracked pools (one per starter token, Meteora DAMM v2 and PumpSwap pools the `liquidity_events` endpoint supports): SHACK / JUP, ASTY / Bonk, NOVA / SOL ([config.ts](backend/src/config.ts)).

A daily discovery step also asks a model with web search for Solana opportunities outside Superteam Earn, checks each page itself (robots.txt respected), and stores verified ones as *web finds*. Web finds sit in the feed and are never picked as Today's one ([discovery.ts](backend/src/collectors/discovery.ts), [ranker.ts:196](backend/src/ranker.ts#L196)).

</details>

<details>
<summary><b>Token checker</b>: what each sign means, and when it counts as a warning</summary>

Every sign says what CoinGecko's data shows, or that CoinGecko did not report it. Missing data is never counted as a pass. The thresholds are in `RULES` ([token-report.ts:378](app/src/features/token/data/token-report.ts#L378)).

| Sign | Warning when | Source field |
|---|---|---|
| Mint authority | Someone can still mint more | `info.mint_authority` |
| Freeze authority | Someone can freeze holders' tokens | `info.freeze_authority` |
| Honeypot | CoinGecko flags it as a honeypot | `info.is_honeypot` |
| Holder concentration | The 10 largest wallets hold 50% or more, or 10 wallets or fewer hold all of it | `info.holders` |
| Launchpad | It has not left its bonding curve. A launchpad block CoinGecko sends but that cannot be read is not reported, never a pass | `info.launchpad_details` |
| Liquidity | Under $50,000 in all its pools together | `token.total_reserve_in_usd` |
| Pool age | Its oldest pool opened under 7 days ago | `pool_created_at` of its top pools |
| Buyers and sellers | Sellers outnumber buyers 1.5 to 1 in its biggest pool over 24 h, with at least 20 different wallets trading (a wallet that bought and sold counts once) | `transactions.h24` |
| Name copies | A token with the same symbol or name has at least 10 times the liquidity of all of this one's pools, and this one is not listed on CoinGecko. If CoinGecko does not report that token's liquidity, or leaves out some of its pools and the rest are under 10 times, the check stays open (not reported), never a pass. It also stays open when either search lists this token as a CoinGecko coin, or with more liquidity than the token's own total, since the answers then contradict each other. A search answer that leaves out a pool's quote token, or names none, is incomplete and shown as an error, and the same pool listed twice with different reserves counts as not reported, within one answer or across the symbol and name searches (which can be read minutes apart). A copy warning needs one search answer that shows the 10 times on its own: a namesake's pools from the two searches are never added together, since their reserves may be from different minutes, and when only that sum would reach 10 times the check stays open. When CoinGecko's answer gives no name for the token, its symbol is not searched as a name, so the check stays open unless the symbol search shows a copy. The search reads the first page of pools CoinGecko returns, so a pass says no bigger namesake is in those top results | `search/pools` for its symbol and its name |

The verdict on top ([token-report.ts:861](app/src/features/token/data/token-report.ts#L861)) counts the warnings. With none, it says "No warning signs found" only when every sign was reported, and adds that the name check covers only the top results of its pool search; one unreported sign is named, and two or more give "Not enough data". It never says "safe". When a refresh of the token's details or its top holders fails, the earlier answer is dropped from the checks and the verdict, never reused as if it were current. Top holders that did not load, or whose latest list is incomplete (no wallets, a missing share, or fewer wallets than an earlier list named), leave the holder check not reported, since the summary cannot be checked against them: neither a pass nor a warning from the summary alone counts, and the row says what the summary claimed. A disagreement an earlier list showed with the summary is still said, so a failed or partial retry never brings back a warning or a holder count that list contradicted. Every wallet a list names is a holder, with or without its share, so a holder count below the wallets named is a disagreement too. When the plan does not include the top holders, the summary's holder row stands. When the market figures cannot be updated, or the safety details or the look-alike search come from the Worker's saved copy, the report keeps them with their time, and the verdict says which answers are from which time instead of "No warning signs found".

The 7-day section reads 4-hour candles from the token's biggest pool, priced in the token whichever side of the pool it is on. It shows the last 4-hour close, dated with the 4 hours it covers and never called the price now, how far it is under the week's high, and the volume of the 24 hours to the newest closed candle, with that end time, against an average earlier day ([token-report.ts:1014](app/src/features/token/data/token-report.ts#L1014)). A candle still open when CoinGecko's answer was read is left out of the line, the last close and the volume; the Worker says when it read each answer, a cached one too, so the phone never judges that by when the answer arrived. A pool with under two days of candles, or with no trading all week, says so instead of drawing a flat line. A candle dated after now is dropped; a last day with a 4-hour candle missing gives no 24-hour volume, and gaps in the earlier days give no average, and newest closed candles missing hide the week, unless no candle shows any trading: the screen says part of the history is missing, never that the pool did not trade. Each answer is dated when the Worker's call to CoinGecko went out, after its own database writes. With any candle of the week missing, the oldest ones included when the pool is known to have opened before the week, the line and the week's high are not shown, however few candles are left. A pool opening date after the read is impossible and is not used. When CoinGecko's answer leaves out one of the token's top pools, describes one without its address or its token sides, or gives one no reserve, its biggest pool is not known, so there is no 24-hour move and no history. When the last close is more than 3 times away from the token's price, the week is still drawn, its last close dated, never called the price now.

The 30-day holder trend is not shown when CoinGecko's holder count is impossible or disagrees with its own top holders' shares, or when the history's own latest count is under what those shares (the top 10's share included) or the holder list need; the screen says why. A wallet valued above the whole token (its fully diluted value, else its market cap) is listed without that value.

Search needs at least 2 letters or numbers, on the phone and on the Worker. A token with a 1-character symbol is found by its name or its address.

</details>

<details>
<summary><b>Backend API</b>: routes and limits</summary>

| Route | What it returns | File |
|---|---|---|
| `GET /brief` | The ranked brief for the profile in the query (`token`, `hold=SYM:usd`, `skill`, `region`, `pkg=name:major`, `replay=1`): `{now, sample, push, runnerUp, items[{event, reasons, push}]}`, at most 30 items. Unknown parameters are refused. | [brief.ts](backend/src/brief.ts) |
| `POST /devices`, `DELETE /devices` | Turns alerts on for a phone (its push token and the answers the ranker uses, checked field by field), or off. The app numbers its requests (`x-change`), and one that arrives after a newer one is refused (409), so a late request does not undo a newer choice. The last number is kept for every phone with alerts on and for the last 500 without; one that arrives after its number was dropped would be applied. A removal is confirmed (200) only once no alert to that phone is being sent, so only an alert already handed to Expo can still arrive; 202 means one was still being sent after 8 seconds. At most 100 phones in this version. | [devices.ts](backend/src/devices.ts) |
| `GET /events` | Stored events, with a cursor (`after`) that never skips or repeats a row; `?id=` gives one event, also when no brief shows it any more | [index.ts](backend/src/index.ts) |
| `GET /discover` | The Discover tab's stored lists, no parameters (any is refused): `{now, opportunities, jobs, sdk, partial}`, each list at most 10 rows and `null` when it could not be read; `partial` names a list that left out a row it could not read | [discover.ts](backend/src/discover.ts) |
| `GET /health` | `ok`, whether the CoinGecko key is set, the next collector run | [index.ts](backend/src/index.ts) |
| `GET /coingecko/{price,ohlcv,pool,trending,movers}` | An allowlisted, D1-cached proxy for the tracked tokens and pools, and the two parameter-free Discover lists | [proxy.ts](backend/src/proxy.ts) |
| `GET /coingecko/{search,token,tokeninfo,chart,holders,holderchart}` | The token checker's routes, for any Solana token: each input is checked, each answer is cached in D1 (1 to 60 minutes by route), one Worker refreshes a key at a time, and their CoinGecko calls share 30 a minute and 3,000 a day. A token CoinGecko does not know is remembered for 5 minutes; a route the key's plan refuses, for an hour. A request that finds another one refreshing the same copy gets the saved one with the time it was read, and the screen shows that time beside each section it fills. | [proxy.ts](backend/src/proxy.ts) |

</details>

## Under the hood

<details>
<summary><b>One pick, explained</b>: how the ranking decides</summary>

`rank(user, events, now)` is a pure function: same profile, same events, same clock, same answer ([ranker.ts:379](backend/src/ranker.ts#L379)). Each event is gated, then scored in points ([ranker.ts:148](backend/src/ranker.ts#L148)):

- **Follows beat holdings.** Following a token gives 40 points. Holding it adds at most 15, reached at $1,000, so a big position cannot win on its own, and an event you only hold is never picked ([ranker.ts:27-28](backend/src/ranker.ts#L27-L28)).
- **Size and freshness.** Bigger moves and withdrawals score more; fresh events score up to 10 more over 24 hours.
- **Deadlines.** Opportunities gain up to 20 points as the deadline nears; past deadlines are dropped.
- **Bars.** An event must clear a bar to be picked (35 points, higher for opportunities, [ranker.ts:55](backend/src/ranker.ts#L55)). Market events older than 48 hours and SDK releases older than a week are not picked.
- **Reasons, not scores.** Every item carries plain sentences built where it was scored, and the runner-up gets one sentence saying why it waited.

</details>

<details>
<summary><b>The same answer every time</b>: Demo replay</summary>

`?replay=1` ranks a fixed batch of four sample events with the real `rank()` at a fixed clock, 14:05 UTC on 11 Dec ([brief.ts:81](backend/src/brief.ts#L81)). Responses carry `sample: true`, the app puts a **Sample** badge on every card and event page, the page adds "Sample event for Demo replay, not live data", and no transaction or link is invented for a sample.

</details>

<details>
<summary><b>Collectors that recover</b>: the schedule</summary>

The Free Workers plan had no cron slot left, so a Durable Object alarm fires every 5 minutes and [schedule.ts](backend/src/schedule.ts) picks one collector group per tick: market (prices and liquidity) at :00, :15, :30 and :45, Superteam hourly at :05, npm four times a day, discovery at :20, :40 and :55, alerts at :10, :35 and :50. A late alarm catches up at most an hour of ticks; a tick that fails three times is given up on; any request re-arms a stopped chain ([ticker.ts](backend/src/ticker.ts)). Each run's outcome is stored in `collector_runs`.

</details>

<details>
<summary><b>A signature you can check</b>: the memo</summary>

The memo is `solbrief:v1:<eventId>:<status>`, with status `investigating`, `not_us` or `planned_migration` (the buttons *Investigating*, *Not us* and *Planned migration*), and the event id validated before signing ([solbrief-memo.ts](app/src/features/brief/memo/solbrief-memo.ts), [format](docs/MEMO_FORMAT.md)). The card refuses to sign unless the connected RPC's genesis hash is devnet's ([devnet.ts](app/src/features/brief/devnet.ts)).

```mermaid
sequenceDiagram
  actor You
  participant App as Sol Brief
  participant RPC as Solana devnet RPC
  participant Wallet as Your wallet
  You->>App: Open a market event, tap Planned migration
  App->>RPC: Genesis hash
  RPC-->>App: Must be devnet's, or the app stops here
  App->>RPC: Latest blockhash, balance and fee
  RPC-->>App: Balance must cover the fee, or the app stops here
  App->>Wallet: v0 transaction with one SPL Memo (Mobile Wallet Adapter)
  You->>Wallet: Approve
  Wallet->>RPC: Sign and send
  Wallet-->>App: Signature
  App-->>You: Update signed, tap to open it in the explorer
```

The wallet pays the fee and is the only signer. The app never sees a private key, and only one wallet request can be open at a time ([wallet-request.ts](app/src/features/wallet/data-access/wallet-request.ts)).

</details>

<details>
<summary><b>What leaves your phone</b>: who sees what</summary>

| Who | What they get | When |
|---|---|---|
| Our backend, `GET /brief` | The tokens, skills, region and SDK versions you picked. Nothing is stored. | Each time the brief loads |
| Our backend, `/devices` | This phone's push token and those same answers, stored until you turn alerts off (see [How it works](#how-it-works) for what stays after that) | Only if you turn alerts on |
| CoinGecko | Nothing from your phone. Only our Worker talks to it. | Never |
| Solana RPC | Your wallet address, to read its balance, activity, `.skr` name and Seeker Genesis Token, and the memo you sign | Only if you connect a wallet |
| Expo and Firebase | The push token and the alert's text | Only if you turn alerts on |
| Expo's update server (EAS Update) | The app's runtime version, channel and running update, the ID of the version built into the APK, and a random ID made for this install, to look for a new version. After an update failed to start, also the IDs of recently failed updates and, once, up to 1,024 characters of the error that stopped it. | At every start, and when the app comes back to the front, at most every 30 minutes |
| Nobody | Your name. It stays on the phone. | |

</details>

<details>
<summary><b>A notification opens the event page</b>: deep links</summary>

[use-notification-deep-link.ts](app/src/features/brief/push/use-notification-deep-link.ts) reads the event id from a tapped notification, on a cold start or in a running app, validates it, opens `/event/[id]`, ignores a repeat of the same tap, and offers **Try again** when the navigation itself fails. Loading the event is separate: the page reads your current brief and, when that does not hold the event yet, the stored event itself from `GET /events?id=` at the same time ([use-brief-event.ts](app/src/features/brief/data/use-brief-event.ts)). Reasons come only from the current brief, so an event that is no longer in it opens without any. The page says not found only when neither has the event, and a failed read shows the error with **Try again**. It is covered by tests that route through the real app layout ([app/test](app/test)).

</details>

## How Sol Brief meets the track

> Build a native Android app for Seeker that only makes sense on a phone, with Coingecko market data at its core and Solana as the backbone.

Every item the listing asks for, in its own words, with where to check it. ✅ done · 🟡 partly · ⬜ not yet.

**Requirements**

| | The listing asks | How Sol Brief meets it | Check it |
|---|---|---|---|
| ✅ | Start from an official template (`npx solana-mobile@latest create`) | Scaffolded from `expo-kit-wallet` | [first commit d5bf8cc](https://github.com/jesterkeri/solbrief/commit/d5bf8cc) |
| ✅ | Native Android app (Expo, React Native or Kotlin); no wrapped web apps | Expo / React Native, built as an APK by EAS | [app.json](app/app.json), [eas.json](app/eas.json) |
| ✅ | Working wallet flow: connect and sign through Mobile Wallet Adapter | Connect, then sign and send a devnet memo from a market event's Team response card | [brief-team-response.tsx](app/src/features/brief/brief-team-response.tsx) |
| ✅ | Coingecko API at the core, attributed wherever it is shown | Every live market event comes from CoinGecko prices or onchain liquidity events; see [Attribution](#how-the-coingecko-api-is-used) | [How the CoinGecko API is used](#how-the-coingecko-api-is-used) |
| ✅ | Keep your API key out of the APK; never commit a key | Key is a Worker secret; the app gets CoinGecko data only from our Worker, never from CoinGecko; the example settings files hold no keys | [coingecko.ts:19](backend/src/coingecko.ts#L19), [brief-api.ts:30](app/src/features/brief/data/brief-api.ts#L30) |
| ✅ | Deployed: works against devnet or mainnet | Backend live on Cloudflare; signing on devnet | [/health](https://solbrief-backend.jesterkeri.workers.dev/health) |

**Eligibility**

| | The listing asks | How Sol Brief meets it | Check it |
|---|---|---|---|
| ✅ | Built during the hackathon | Everything here was built from 10 Dec 2026, starting from the official template | [commit history](https://github.com/jesterkeri/solbrief/commits) |
| ✅ | One project, one track | Entered in this track only | [fields.md](.github/submission/fields.md) |

**What to submit**

| | The listing asks | Status | Where |
|---|---|---|---|
| ✅ | A public GitHub repo | This repo | |
| ✅ | An installable APK, linked from the README (a GitHub release works) | EAS build of this code, on GitHub Releases | [Latest release](https://github.com/jesterkeri/solbrief/releases/latest) |
| ✅ | A demo video of up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link, showing the wallet flow on a Seeker, an Android device or an emulator with the Fake Wallet | 1:26, on an Android phone, unlisted on YouTube | [Demo video](#demo-video) |
| ✅ | README: setup steps | [Try it in five minutes](#try-it-in-five-minutes), [Run it locally](#run-it-locally) | |
| ✅ | README: an `.env.example` with no real keys | [`app/.env.example`](app/.env.example), [`backend/.dev.vars.example`](backend/.dev.vars.example) | |
| ✅ | README: a short "How Coingecko API is used" section | [How the CoinGecko API is used](#how-the-coingecko-api-is-used) | |
| ✅ | README: a "How Solana Mobile is used" section | [How Solana Mobile is used](#how-solana-mobile-is-used) | |
| ✅ | README: two to four screenshots or GIFs | Four, taken on an Android phone on 15 Dec 2026 | [At a glance](#at-a-glance) |
| ✅ | Coingecko API data attributed wherever it's shown | See [Attribution](#how-the-coingecko-api-is-used) | |
| ✅ | Form: project name and pitch, how Coingecko is used, how the app uses Solana, team X handles, optional Coingecko feedback | Drafted for the form | [fields.md](.github/submission/fields.md) |
| ✅ | Not considered for prizes: web apps, PWAs or wrapped web apps of any kind | A native Expo / React Native app, no web wrapper | [app.json](app/app.json) |

**What judges look for**

| | Criterion | How Sol Brief answers it | Check it |
|---|---|---|---|
| ✅ | Usefulness: a real problem for a specific user. Would someone use it next week? | One pick per brief across tokens, work and code, with its reasons, for someone who does more than one thing on Solana | [The problem](#the-problem), [The idea](#the-idea) |
| ✅ | Coingecko data at work: the data drives the product, and it's used well | Liquidity withdrawals (with their transaction, on live events) outrank bigger price headlines when you follow the pool's token | [Demo replay result](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500) |
| ✅ | Execution: it works end to end. Judges install the APK and run the connect and sign flow themselves | The five-minute path; connect and sign run on the Demo replay's market event, since a live market event appears only when a threshold is crossed | [Try it](#try-it-in-five-minutes) |
| ✅ | Solana integration: meaningful use of Solana through Mobile Wallet Adapter or Seeker Connect | MWA connect and sign, SPL Memo, devnet check by genesis hash, wallet balance and activity | [How Solana Mobile is used](#how-solana-mobile-is-used) |
| ✅ | Design and demo: clear mobile UX and a clear 3-minute story | Screens are built and tested, and the video walks one real day in 1:26 | [Demo video](#demo-video) · [Everything Sol Brief does](#everything-sol-brief-does) |
| ✅ | Does it only make sense on a phone? | The wallet signs on the phone through MWA, the Seeker features read the device's wallet, and a tapped notification opens its event page | [How Solana Mobile is used](#how-solana-mobile-is-used) |

**Bonus**

| | The listing asks | Status | Check it |
|---|---|---|---|
| ✅ | The Seeker Genesis Token | A "Seeker verified" chip when the connected wallet holds it | [use-has-seeker-genesis-token.ts](app/src/features/wallet/data-access/use-has-seeker-genesis-token.ts) |
| 🟡 | SKR | The wallet's `.skr` domain is shown; the SKR token itself is not used | [use-get-primary-skr-domain.ts](app/src/features/wallet/data-access/use-get-primary-skr-domain.ts) |
| ⬜ | Ready to submit to the dApp Store | Not submitted; the APK is an EAS release build | |

## Proof

- **Live backend.** [`/health`](https://solbrief-backend.jesterkeri.workers.dev/health) shows the key is configured and when collectors run next. Collectors have run live since 14 Dec 2026; a live [work brief](https://solbrief-backend.jesterkeri.workers.dev/brief?skill=Video&skill=Writing&region=Nigeria) returns Superteam opportunities from the live collector.
- **Real CoinGecko data, stored.** The live event store shows what the collectors read from CoinGecko: [price readings](https://solbrief-backend.jesterkeri.workers.dev/events?type=price_move&limit=10) (read every 15 minutes, stored once per token, 6-hour window and move bucket), and [liquidity withdrawals](https://solbrief-backend.jesterkeri.workers.dev/events?type=liquidity_withdrawal&limit=10) from the tracked pools, each with its transaction signature. Small moves and withdrawals are stored but stay below the line, so they do not appear in a brief.
- **Tests.** Backend: 173 Vitest files, 679 passed and 1 skipped. App: 366 Node tests, and 700 Jest tests through the real screens and router passed, 1 skipped. All run offline in [CI](.github/workflows/ci.yml) on every push.

## Code map

```
app/                        Android app (Expo, React Native)
  src/app/                  Routes: tabs Brief, Discover, Wallet, Settings; event/[id], token
  src/features/brief/       The brief: setup, feed, event card, replay, team response
    data/                   GET /brief client, profile, event wording
    memo/                   The solbrief:v1 memo format
    push/                   Alerts on this phone, push token and notification deep link
  src/features/token/       The token checker: search, warning signs, 7-day chart, holders
  src/features/wallet/      MWA connect, balance, activity, .skr and Seeker chip, memo transaction
  src/features/cluster/     Devnet by default, custom RPC
  test/                     Jest screen and routing tests
  .agents/, .claude/        Solana Mobile agent skills installed with the template (docs, not app code)
backend/                    Cloudflare Worker
  src/index.ts              Routes
  src/brief.ts              GET /brief and Demo replay
  src/ranker.ts             The ranking engine
  src/collectors/           CoinGecko prices and liquidity, Superteam, npm, discovery
  src/ticker.ts             Durable Object alarm, the collector schedule
  migrations/               D1 schema
  test/                     Vitest suites
docs/MEMO_FORMAT.md         The solbrief:v1 memo format, for anyone reading memos back
.github/workflows/ci.yml    CI: typecheck and every test for both packages, lint and format for the app
.github/submission/         The hackathon form answers
.github/assets/             The banner and its source
```

Read first: [ranker.ts](backend/src/ranker.ts), [brief.ts](backend/src/brief.ts), [liquidity.ts](backend/src/collectors/liquidity.ts), [brief-feature-feed.tsx](app/src/features/brief/brief-feature-feed.tsx), [brief-team-response.tsx](app/src/features/brief/brief-team-response.tsx), [execute-wallet-sign-and-send-transaction.tsx](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx).

## Run it locally

Settings files with no real keys: [`app/.env.example`](app/.env.example) and [`backend/.dev.vars.example`](backend/.dev.vars.example) (`.dev.vars` is Wrangler's name for `.env`).

What runs in a fresh clone with no account:

```bash
cd backend && npm ci && npm run typecheck && npm test
cd ../app && npm ci && npx tsc --noEmit && npm test
```

Run the backend locally (CoinGecko collectors need a key; everything else works without one):

```bash
cd backend
npx wrangler d1 migrations apply solbrief --local
cp .dev.vars.example .dev.vars    # optional: add your CoinGecko key here
npm run dev                       # http://localhost:8787/health
```

Build the app (needs an [Expo](https://expo.dev) account for EAS builds, or Android Studio for a local build):

```bash
cd app
cp .env.example .env              # set EXPO_PUBLIC_API_URL to your backend
npm run android                   # local dev build on a device or emulator
```

Alerts need your own Firebase project, because Android push goes through it: save its `google-services.json` for the package `com.solbrief.app` in `app/`, or, for an EAS build, as the EAS file variable `GOOGLE_SERVICES_JSON`. A local build without it works, with alerts unavailable; an EAS build without it fails.

| Setting | Where | What it turns on |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | app (`.env` or EAS env) | The backend the app reads its brief from. Public, not a secret. |
| `COINGECKO_API_KEY` | Worker secret | CoinGecko collectors and the proxy |
| `OPENROUTER_API_KEY` | Worker secret, optional | The daily discovery of web finds |

### Updates without a reinstall

The app takes new versions in place through [EAS Update](https://docs.expo.dev/eas-update/introduction/) ([`expo-updates`](app/package.json)). It checks when it starts and when it comes back to the front (at most every 30 minutes, though setting the phone's clock ahead can bring a check sooner), downloads in the background, and offers **Restart now**; a version not applied that way opens at the next start. Android runs these calls one at a time, so no new check is sent while one is still out; one that never answers stops the checks until the app is started again ([`use-app-update.ts`](app/src/features/shell/data-access/use-app-update.ts), [`shell-ui-update-banner.tsx`](app/src/features/shell/ui/shell-ui-update-banner.tsx)).

Each build profile in [`app/eas.json`](app/eas.json) has its own channel, and the runtime version is a fingerprint of the native code ([`app/app.json`](app/app.json)), so an update only reaches builds it can run on. A published update reaches every phone on its channel at its next check, so only the project owner publishes, and only after the check below. It uses the [EAS CLI](https://docs.expo.dev/eas-update/getting-started/) (`npm install -g eas-cli`, then `eas login`).

1. The runtime version is computed where the command runs, and the Firebase file `app/google-services.json` is part of it, so publish from a checkout that has the same file the build used. Check that the runtime version matches the one on the build's page at expo.dev; if it does not, the update would reach no phone:

   ```bash
   cd app
   npx expo-updates runtimeversion:resolve --platform android   # prints {"runtimeVersion": "…", …}
   ```

2. With `--environment preview`, the bundle is made on your computer with the settings of the EAS `preview` environment. With an environment selected, EAS does not read a local `app/.env` into that bundle, so set `EXPO_PUBLIC_API_URL` in the environment itself. The backend address is not part of the runtime version, so an update bundled without it would still reach every phone. The bundler checks the address it actually gets: a release bundle stops unless `EXPO_PUBLIC_API_URL` is the backend's plain `https://` address alone, with no path, spaces, query, fragment or stray characters in the host (`https://<worker>.workers.dev`, not its `/brief` link), and stops when `EXPO_NO_CLIENT_ENV_VARS` is set, because Expo then leaves the address out of the bundle ([`release-api-url.js`](app/scripts/release-api-url.js), run from [`metro.config.js`](app/metro.config.js)). A variable with Secret visibility is listed by `eas env:list` but cannot be read on your computer, so give it Plain text or Sensitive visibility. Before publishing, check that this address answers a brief the app can read. A healthy `/health` is not enough: a Worker whose database migrations were not applied answers `/health` and fails `/brief`. The check reads the value from the same EAS environment, applies the bundler's rule to it, asks `<address>/brief` as the app does (every redirect must stay on `https://`, since a release APK refuses plain http), reads the answer with the app's own parser and refuses the demo brief; it prints `OK` or `Do not publish` with the reason, and exits 1 on a problem ([`check-release-api.ts`](app/scripts/check-release-api.ts)):

   ```bash
   # still in app/ from step 1
   eas env:exec preview 'node scripts/check-release-api.ts'
   ```

3. Publish to the phones running a `preview` build:

   ```bash
   eas update --channel preview --environment preview --message "What changed"
   ```

Only JavaScript and images travel this way. A change to native code (a new native package, a permission) changes the fingerprint and needs a new APK. So can changes that look harmless: the fingerprint also covers `app.json`, the `package.json` scripts, `.gitignore`, fonts and icons, which is why the runtime version check comes first. A phone with a build from before `expo-updates` was added needs that newer APK once.

## Designed, not built yet

The design for Sol Brief has more screens than this version. These are planned next and are **not in the app today**. Most need live data the backend does not collect yet, and the app does not fill the gap with made-up data.

| Planned screen | What it will do | In the app today |
|---|---|---|
| Discover search | Search across what Discover lists | The Discover tab: trending pools, top movers, open opportunities, Solana jobs and recent SDK versions, without search |
| Holdings | What your wallet holds, with values | The Wallet tab: SOL balance and activity |
| Token page | One token with its price chart, for the tokens you follow | The token checker shows a 7-day chart for any token you look up |
| Following | Deadlines you follow, with a countdown and reminders | Nothing yet |
| Past briefs | Earlier days, one small deck each | Only the current brief |
| Opportunity page | A page made for bounties, projects and hackathons | The same event page as every other event |
| Notification settings | Finer control, with quiet hours | One switch for alerts in Settings |
| Demo replay with a moving clock | Watch the batch arrive through the day | Demo replay with the result at 14:05 UTC |

## Honest limits

- **Alerts have room for 100 phones.** The Free Workers plan gives each run 10 ms of CPU, so a run checks 25 phones; the app says so when it is full. A phone that has not opened the app for 30 days then gives its place to a new one. Nothing proves that a registration comes from a real phone, so someone could fill the places on purpose. An alert is sent at most once: if the push service fails, it is not retried.
- **Phantom shows a red "identity could not be verified" notice when you connect.** The app names itself to wallets as `solbrief://` ([app-providers.tsx:14](app/src/features/core/data-access/app-providers.tsx#L14)), not as a website, so there is no site for the wallet to check it against. Connecting and signing still work.
- **Team responses are not verified or read back.** Anyone's wallet can sign a note, and the app does not yet read notes back onto the card; it says so on the card.
- **Twelve tokens, and a tracked pool for three of them (JUP, BONK, SOL).** CoinGecko's `liquidity_events` endpoint supports only PumpSwap and Meteora DAMM v2 pools, so the tracked pools are small: on 15 Dec 2026 the JUP one held about $40,000 and the BONK one about $400. A live withdrawal of $25,000 is therefore unlikely for JUP and not possible for BONK at that size; the Demo replay shows one with sample data.
- **The live brief starts from 14 Dec 2026.** Earlier events were not collected, so a fresh live brief can be quiet. On 15 Dec JUP fell 11.2% in 24 hours and became the first live CoinGecko event a brief ranked; no withdrawal had reached $25,000 by then. The readings are stored and public at [`/events`](https://solbrief-backend.jesterkeri.workers.dev/events).

- **The token checker reads CoinGecko's data and nothing else.** It does not read the chain itself, so a sign CoinGecko does not report is shown as not reported, and "No warning signs found" is never a promise that a token is safe. Top holders and holder history need CoinGecko's Analyst plan or above; on a lower plan those two parts say they are not available and the rest of the check still works. All phones share 3,000 new CoinGecko lookups a day, and a first look at a token costs up to seven.

## License

The app keeps the template's [Apache License 2.0](app/LICENSE). Its fonts are cuts of Google Sans Flex, under the [SIL Open Font License](app/assets/fonts/OFL-GoogleSansFlex.txt). Token logos belong to their projects.
