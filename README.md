<h1 align="center">Sol Brief</h1>

<p align="center"><b>Your Solana day, ranked for you: one thing that matters, with the evidence.</b><br>
A native Android app that reads CoinGecko market and liquidity data, Superteam Earn opportunities and Solana SDK releases, ranks them against the tokens you follow, the work you do and the SDKs you use, and lets you sign a response on Solana devnet with Mobile Wallet Adapter.</p>

<p align="center"><b><a href="https://github.com/jesterkeri/solbrief/releases">Download the APK</a> · <a href="#try-it-in-five-minutes">Try it in five minutes</a> · <a href="https://solbrief-backend.jesterkeri.workers.dev/health">Live backend</a> · <a href="https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500">Live ranked brief (JSON)</a></b></p>

Sol Brief tells you the one thing happening on Solana right now that matters most to you. In setup you say which tokens you follow, what work you do, your region and which SDKs your repo uses; a ranking engine reads what [CoinGecko](#how-the-coingecko-api-is-used) observed (price moves and liquidity pulled from pools you care about), new [Superteam Earn](https://superteam.fun/earn) bounties, projects and hackathons, and new major releases of five Solana SDKs. Each time your brief refreshes it picks at most one event as **Today's one**, says in plain words why it won and what waited, and keeps the rest in your feed. The engine also weighs token holdings: the backend API takes them (`hold=SYM:usd`) and the Demo replay shows them at work, but app setup does not ask for them yet. On any market event you can sign a short note from your wallet through [Mobile Wallet Adapter](#how-solana-mobile-is-used), sent as an SPL Memo on devnet.

**Built for** Long Tail · [Seeker Mobile Apps with CoinGecko Data](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data) (Solana Mobile × CoinGecko × Superteam). [How it meets the track ↓](#how-sol-brief-meets-the-track)

## At a glance

|                  |                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What it is**   | A native Android app (Expo, React Native) plus a Cloudflare Worker that collects and ranks events. Started from the official `expo-kit-wallet` template ([first commit](https://github.com/jesterkeri/solbrief/commit/d5bf8cc)).                                                                                                                                                                                                  |
| **Who it's for** | Anyone who does more than one thing on Solana: follows tokens, takes bounties, ships code. Different profiles get different briefs from the same events.                                                                                                                                                                                                                                                                          |
| **Data**         | CoinGecko `/simple/price` and onchain `liquidity_events` ([prices.ts:57](backend/src/collectors/prices.ts#L57), [liquidity.ts:122](backend/src/collectors/liquidity.ts#L122)); Superteam Earn listings and hackathons ([superteam.ts](backend/src/collectors/superteam.ts)); npm registry for SDK majors ([npm.ts](backend/src/collectors/npm.ts)).                                                                               |
| **The decision** | One ranking function that gives the same answer for the same profile, events and time: thresholds per event type, follows beat holdings, exposure is capped, deadlines and freshness count, at most one pick ([ranker.ts:379](backend/src/ranker.ts#L379)).                                                                                                                                                                       |
| **Wallet**       | Connect with Mobile Wallet Adapter; sign and send a devnet SPL Memo `solbrief:v1:<eventId>:<status>` ([execute-wallet-sign-and-send-transaction.tsx:43](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx#L43)).                                                                                                                                                                                          |
| **Seeker**       | Shows your `.skr` domain ([use-get-primary-skr-domain.ts:9](app/src/features/wallet/data-access/use-get-primary-skr-domain.ts#L9)) and a "Seeker verified" chip when the wallet holds the Seeker Genesis Token ([use-has-seeker-genesis-token.ts:9](app/src/features/wallet/data-access/use-has-seeker-genesis-token.ts#L9)).                                                                                                     |
| **Keys**         | The CoinGecko key is a Worker secret ([coingecko.ts:19](backend/src/coingecko.ts#L19)). The app never holds it: it calls only our own backend, `GET /brief` ([brief-api.ts:12](app/src/features/brief/data/brief-api.ts#L12)), `GET /coingecko/price` ([prices-api.ts:11](app/src/features/brief/data/prices-api.ts#L11)) and, when alerts are turned on or off, `/devices` ([alerts.ts](app/src/features/brief/push/alerts.ts)). |
| **Proof**        | Live collectors since 14 Dec 2026 ([/health](https://solbrief-backend.jesterkeri.workers.dev/health)); 818 backend and app tests pass in [CI](.github/workflows/ci.yml) (2 skipped), with no network and no secrets.                                                                                                                                                                                                              |
| **Size**         | About 8,000 lines of TypeScript, plus about 15,700 lines of tests. First commit 10 Dec 2026.                                                                                                                                                                                                                                                                                                                                      |
| **Try it**       | Install the APK, open **Settings → Demo replay**, pick a person, then sign a note on the withdrawal card.                                                                                                                                                                                                                                                                                                                         |

**Reviewing with an AI assistant?** Give it this README. Claims link to the code that does them. [Everything Sol Brief does](#everything-sol-brief-does) and [Under the hood](#under-the-hood) are the full reference, and the [code map](#code-map) says where each piece lives.

## The problem

Someone active on Solana watches several things at once: the tokens they hold and follow, the pools those tokens trade in, the bounties and projects that fit their skills, and the SDKs their code depends on. Today that means a price app with alerts on every token, a scroll through Superteam Earn, and release pages checked by hand. Price alerts fire on every move of every token you hold, so the one that matters (liquidity pulled from a pool you follow, a bounty for your skill that closes tomorrow) arrives looking exactly like the noise, or never arrives because no app watches that kind of event for you. Nothing decides, for one person, which single thing today deserves their attention and says why.

## The idea

Sol Brief makes that decision. Every event is scored against your profile by the same rules, and the app shows one winner with its reasons, then the rest of your brief in order, each with its own reasons. The person's job shrinks to reading one card.

**One batch of events, four people, four different results.** The Demo replay ranks one fixed batch of four sample events from 11 Dec with the real engine on a fixed clock (14:05 UTC, 11 Dec), so a judge gets the same answer on any day ([brief.ts:81](backend/src/brief.ts#L81)). These results come from the live backend, in the words the app shows (the app rewords the backend's alert wording for the runner-up, [describe-event.ts:118](app/src/features/brief/data/describe-event.ts#L118)):

| Person                      | Today's one                            | Why, as the app says it                                                                                 | What waited, as the app says it                                                                      |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Follows JUP, holds BONK     | $1.2M pulled from the SHACK / JUP pool | "You follow JUP." "$1,200,000 was withdrawn from the SHACK / JUP pool in one transaction."              | "BONK's 18% rise is something you only hold and do not follow, so it was not picked as today's one." |
| Video skills, Nigeria       | Video bounty, 1,500 USDC               | "This opportunity matches your skills: Video." "It is listed for your region." "It closes in 20 hours." |                                                                                                      |
| Repo uses `@solana/kit` 2.x | Solana Kit 3.0 is out                  | "Your repo declares @solana/kit 2.x." "A newer major, 3.x, is available."                               |                                                                                                      |
| A quiet day                 | Nothing                                | "No event in this sample fits this person." Nothing is picked, so nothing would be sent.                |                                                                                                      |

Check it yourself: [JUP and BONK](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500) · [Video, Nigeria](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&skill=Video&region=Nigeria) · [Kit 2.x](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&pkg=%40solana%2Fkit%3A2) · [quiet](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1).

The liquidity withdrawal is the deepest card. CoinGecko's onchain `liquidity_events` endpoint gives the amount and the original transaction, so the card shows **what CoinGecko observed**, a link to the transaction on Solscan ([describe-event.ts:220](app/src/features/brief/data/describe-event.ts#L220)), **what we don't know** (who withdrew, and why), and a **Team response** card where you sign a note from your wallet on devnet.

## Try it in five minutes

1. Install the APK from [Releases](https://github.com/jesterkeri/solbrief/releases) on an Android phone or emulator. Any MWA wallet works; on an emulator use the mock wallet from Solana Mobile's [development setup](https://docs.solanamobile.com/get-started/development-setup).
2. Open **Settings → Demo replay**, pick **Tokens and assets**, and tap **Start replay**. The JUP withdrawal is Today's one, and BONK waits with its reason.
3. Tap **See the evidence**. Read _Why this is your one_, _What waited_ and _What we don't know_.
4. In **Team response**, tap **Connect wallet**, approve in your wallet, then tap **Planned migration**. Your wallet signs and sends a devnet SPL Memo; the card shows **Update signed** and the transaction opens in the explorer. No tokens move; the wallet pays the devnet fee, so the account needs a little devnet SOL.
5. Back in Demo replay, try the other three people. Then **Exit replay** and run setup to see your own live brief. A live CoinGecko event reaches it only when a token you follow moves 8% or more in 24 hours or a tracked pool loses $25,000 or more in one transaction, so on a calm day the live brief holds opportunities and SDK releases, or nothing.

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

Your profile lives on the phone and travels in the query of `GET /brief`, which stores nothing. Only if you turn on alerts does the backend keep something: this phone's push token and the answers the ranker uses, never your name ([profile.ts](app/src/features/brief/data/profile.ts), [devices.ts](backend/src/devices.ts)). Turning alerts off deletes the answers; the list of alerts already sent (push token, event id, time) stays, so none is ever sent twice, and so does the push token with the time of the turning off, so a late request cannot turn them back on ([0004_push.sql](backend/migrations/0004_push.sql)).

| Built on                                                        | What it does here                                                                 | Where                                                                                                                                                      |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CoinGecko API (Analyst plan)                                    | Prices and 24 h moves; liquidity removed from tracked pools, with the transaction | [prices.ts](backend/src/collectors/prices.ts), [liquidity.ts](backend/src/collectors/liquidity.ts), [coingecko.ts](backend/src/coingecko.ts)               |
| Mobile Wallet Adapter                                           | Connect, then sign and send the memo transaction                                  | [app-providers.tsx:35](app/src/features/core/data-access/app-providers.tsx#L35), [brief-team-response.tsx](app/src/features/brief/brief-team-response.tsx) |
| Solana Kit + `@solana-program/memo`                             | Builds the v0 memo transaction, wallet as fee payer                               | [execute-wallet-sign-and-send-transaction.tsx](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx)                                  |
| `@solana-mobile/skr-domain`, `@solana-mobile/skr-genesis-token` | `.skr` name and Seeker verified chip on the wallet screen                         | [wallet/data-access](app/src/features/wallet/data-access)                                                                                                  |
| Expo Notifications                                              | The alert itself, this phone's push token, and tap-to-open-event deep link        | [push](app/src/features/brief/push)                                                                                                                        |
| Cloudflare Workers, D1, Durable Objects                         | Backend, storage, the 5-minute collector schedule                                 | [index.ts](backend/src/index.ts), [ticker.ts](backend/src/ticker.ts), [migrations](backend/migrations)                                                     |

## Why it is built this way

**One pick, not a list.** A feed of every price move is what people already have, and it is the reason the important alert gets missed. Each brief picks at most one event, called Today's one, and says why it beat the others. The brief is ranked again on every refresh, so the pick can change during the day as new events arrive, and when nothing clears the bar there is no pick at all. The other events that match your profile stay in the feed, in order and up to the brief's limit of 30, under _Also in your brief_ (or _What happened_ when there is no pick); they simply do not compete for the top.

**Following counts for more than holding.** People hold tokens they never chose: airdrops, leftovers, dust. Following a token is a deliberate signal that you care about it, so a followed token earns 40 points and a held one adds at most 15, reached at $1,000. That cap means a large position cannot push an event to the top on its own, and an event about a token you only hold is shown in your feed but never picked as Today's one.

**Liquidity leaving a pool can matter more than a bigger price headline.** A price move tells you something already happened. Liquidity pulled from a pool you follow is a signal about the market you trade in, and on live events CoinGecko's onchain `liquidity_events` endpoint gives the amount and the transaction, so the claim is checkable (the Demo replay's amount is sample data, with no transaction). In the Demo replay, $1.2M leaving a JUP pool beats BONK's 18% rise for someone who follows JUP and only holds BONK.

**Every item explains itself in words.** Scores stay inside the engine. The app shows sentences built at the moment each event was scored ("You follow JUP.", "It closes in 20 hours."), plus a short _What we don't know_ on market events, because a withdrawal does not tell you who made it or why.

**The API key never reaches the phone.** CoinGecko is called only by a small Cloudflare Worker that holds the key as a secret. The app talks only to that Worker: `GET /brief` for the brief, and `/devices` when you turn alerts on or off.

**A response is a signed statement, not a payment.** On a market event's Team response card, the connected wallet signs a one-line SPL Memo on devnet, such as `solbrief:v1:<eventId>:planned_migration`. No tokens move, the statement is tied to the exact event, and a judge can try it for free with devnet SOL. This build does not check that the wallet belongs to the team, and the card says so.

**A fixed replay so judges see the same thing.** Live data depends on the day. The Demo replay runs the real engine on a fixed batch of four sample events at a fixed time, so the same person gets the same result on any day, and every sample is labelled as one.

## How the CoinGecko API is used

CoinGecko is where every market event comes from; without it the brief has no tokens, no pools and no withdrawals.

- **Price moves.** Every 15 minutes the Worker calls `/simple/price` once for twelve tokens ([config.ts:76](backend/src/config.ts#L76)) with 24 h change ([prices.ts:57](backend/src/collectors/prices.ts#L57)) and stores valid readings as `price_move` events without applying any threshold: one per token, per 6-hour window and per 4-point move bucket, keeping the first reading in each ([prices.ts:19](backend/src/collectors/prices.ts#L19)), so a calm token adds about one row per window. Only a move of at least 8% can be ranked ([ranker.ts:166](backend/src/ranker.ts#L166)).
- **Prices now.** _Your tokens now_ in the brief shows the price and 24 h move of each token you follow, with the time of the oldest reading shown ([token-prices.tsx](app/src/features/brief/ui/token-prices.tsx)). The app asks our backend for all twelve at once, and any allowed request is answered from that one cached list, so all phones together cost about one CoinGecko call a minute ([proxy.ts:72](backend/src/proxy.ts#L72)). A token with no usable price says "No price right now".
- **Liquidity withdrawals.** Every 15 minutes it calls `/onchain/networks/solana/pools/{pool}/liquidity_events?kind=remove` on one tracked pool each for JUP, BONK and SOL ([liquidity.ts:122](backend/src/collectors/liquidity.ts#L122)) reads the first page of 50 rows and keeps one event per transaction, with the USD amount and signature; a transaction with an unreadable row is skipped rather than stored with a partial amount. No threshold is applied when storing; a withdrawal of at least $25,000 qualifies for ranking ([ranker.ts:25](backend/src/ranker.ts#L25)).
- **Ranking input.** These events compete with opportunities and SDK releases in the same `rank()` call, so CoinGecko data decides what wins for a holder or follower.
- **Key safety.** The Pro API key is the Worker secret `COINGECKO_API_KEY`, sent only as the `x-cg-pro-api-key` header from the Worker ([coingecko.ts:19](backend/src/coingecko.ts#L19)). `/health` reports only whether it is set. No key is in the APK or the repo.
- **Attribution.** Following [CoinGecko's attribution guide](https://brand.coingecko.com/resources/attribution-guide), the app credits live CoinGecko data as "Powered by CoinGecko API", a link to [coingecko.com/en/api](https://www.coingecko.com/en/api/) ([coingecko-credit.tsx](app/src/features/brief/ui/coingecko-credit.tsx), text and link in [describe-event.ts:144-145](app/src/features/brief/data/describe-event.ts#L145)). It sits beside the data it credits: under every live CoinGecko card in the feed ([brief-feature-feed.tsx:59](app/src/features/brief/brief-feature-feed.tsx#L59)); right under the prices in _Your tokens now_ ([token-prices.tsx:59](app/src/features/brief/ui/token-prices.tsx#L59)); under the details of a live CoinGecko event page ([brief-feature-event.tsx:130](app/src/features/brief/brief-feature-event.tsx#L130)); in the _What waited_ box when that line describes a CoinGecko event ([brief-feature-event.tsx:110](app/src/features/brief/brief-feature-event.tsx#L110)); and in Settings beside the other sources ([settings-feature-entry.tsx:76](app/src/features/settings/settings-feature-entry.tsx#L76)). Live Superteam and npm events keep their own source line, so CoinGecko is never credited for another provider's data. Demo replay events are fixed samples, not CoinGecko responses, so they carry no credit and their pages say "Sample event for Demo replay, not live data" instead ([brief-feature-event.tsx:134](app/src/features/brief/brief-feature-event.tsx#L134)).

## How Solana Mobile is used

- **Official template.** The app was scaffolded with `npx solana-mobile@latest create` from the `expo-kit-wallet` template, which wires in Mobile Wallet Adapter ([first commit](https://github.com/jesterkeri/solbrief/commit/d5bf8cc)).
- **Connect.** `MobileWalletProvider` from `@wallet-ui/react-native-kit` with the identity _Sol Brief_ ([app-providers.tsx:35](app/src/features/core/data-access/app-providers.tsx#L35)). The Wallet tab shows the account, devnet balance and recent transactions with explorer links.
- **Sign.** The Team response card checks the cluster really is devnet by its genesis hash ([devnet.ts](app/src/features/brief/devnet.ts)), builds a v0 transaction with one SPL Memo, `solbrief:v1:<eventId>:<status>` ([solbrief-memo.ts](app/src/features/brief/memo/solbrief-memo.ts)), checks the balance covers the fee, and calls `signAndSendTransactionMessageWithSigners` ([execute-wallet-sign-and-send-transaction.tsx:60](app/src/features/wallet/util/execute-wallet-sign-and-send-transaction.tsx#L60)). The signature opens in the explorer.
- **Seeker.** On a Seeker the account card shows the wallet's `.skr` domain and a **Seeker verified** chip when it holds the Seeker Genesis Token, both read from mainnet.
- **Built for a phone.** A brief like this belongs in a notification. Turn on alerts and the backend runs the same ranking for your phone, up to three times an hour, and sends the one event it picks: at most one alert every 30 minutes, never the same event twice, and none when nothing clears the bar ([push.ts](backend/src/push.ts), [alerts.ts](app/src/features/brief/push/alerts.ts)). Tapping it opens that event's page, from a cold start or a running app ([use-notification-deep-link.ts](app/src/features/brief/push/use-notification-deep-link.ts)); an event newer than the brief on screen is fetched first, and one that is gone, or a backend that cannot be reached, shows a not-found or error page ([use-brief-event.ts](app/src/features/brief/data/use-brief-event.ts)).

## Everything Sol Brief does

<details>
<summary><b>The app</b>: tabs, screens and states</summary>

Expo Router tabs in [app/src/app](app/src/app): **Brief**, **Wallet**, **Settings**, plus a hidden event route.

| Screen      | What you see and do                                                                                                                                                                                                                                                                                                                                                                          | File                                                                                                                                          |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup       | Intro, how it works, your name, what to watch (Tokens and assets, Work and opportunities, Developer updates), up to 3 of 12 tokens (SOL, JUP, BONK, SKR, PENGU, WIF, PYTH, JTO, RAY, ORCA, RENDER, HNT; pulled liquidity is watched for the first three), 10 skills, 28 regions, 5 SDKs with your major version. Stored on the phone; the server keeps the answers only while alerts are on. | [brief-feature-setup.tsx](app/src/features/brief/brief-feature-setup.tsx), [profile.ts](app/src/features/brief/data/profile.ts)               |
| Your brief  | _Today's one_ with **See the evidence**, then _Your tokens now_ (live CoinGecko prices of the tokens you follow), then _Also in your brief_ (_What happened_ when nothing was picked). Loading, error with **Try again**, and empty states ("Nothing needed you today"). Live briefs refresh on pull and every 5 minutes.                                                                    | [brief-feature-feed.tsx](app/src/features/brief/brief-feature-feed.tsx)                                                                       |
| Event       | _Why this is your one_, _What waited_, _Details_, _What we don't know_, the Team response card, evidence links (Solscan, CoinGecko, the listing, the release).                                                                                                                                                                                                                               | [brief-feature-event.tsx](app/src/features/brief/brief-feature-event.tsx), [describe-event.ts](app/src/features/brief/data/describe-event.ts) |
| Demo replay | The fixed batch (08:30 Solana Kit 3.0, 09:15 video bounty, 11:40 BONK +18%, 14:02 $1.2M pulled from a JUP pool) and four people to replay it for.                                                                                                                                                                                                                                            | [brief-feature-replay.tsx](app/src/features/brief/brief-feature-replay.tsx)                                                                   |
| Wallet      | Connect, account with `.skr` name and Seeker chip, balance, activity grouped by date with explorer links.                                                                                                                                                                                                                                                                                    | [wallet](app/src/features/wallet)                                                                                                             |
| Settings    | Alerts on or off, Demo replay, start setup again, cluster and RPC URL, notification test (gets this phone's push token), theme.                                                                                                                                                                                                                                                              | [settings-feature-entry.tsx](app/src/features/settings/settings-feature-entry.tsx)                                                            |

</details>

<details>
<summary><b>Event types</b>: what qualifies, and from where</summary>

| Type                   | Source                                 | Qualifies when                                                                                                                                                                                                | Collector                                                                   |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `price_move`           | CoinGecko `/simple/price`              | Stored without a threshold (first reading per token, 6-hour window and 4-point move bucket); ranked when the 24 h move is 8% or more, on a token you follow (a token you only hold is shown but never picked) | [prices.ts](backend/src/collectors/prices.ts)                               |
| `liquidity_withdrawal` | CoinGecko onchain `liquidity_events`   | Usable removals on the first page of 50 rows are stored without a threshold; ranked when $25,000 or more left in one transaction, from a tracked pool of a token you follow (held only: shown, never picked)  | [liquidity.ts](backend/src/collectors/liquidity.ts)                         |
| `opportunity`          | Superteam Earn listings and hackathons | Your skill and region match, deadline not passed                                                                                                                                                              | [superteam.ts](backend/src/collectors/superteam.ts)                         |
| `sdk_major`            | npm registry                           | A newer stable major than the one you declared, for `@solana/kit`, `@solana/web3.js`, `@coral-xyz/anchor`, `@solana-mobile/mobile-wallet-adapter-protocol`, `@solana/spl-token`                               | [npm.ts](backend/src/collectors/npm.ts), [config.ts](backend/src/config.ts) |

Tracked pools (one per starter token, Meteora DAMM v2 and PumpSwap pools the `liquidity_events` endpoint supports): SHACK / JUP, ASTY / Bonk, NOVA / SOL ([config.ts](backend/src/config.ts)).

A daily discovery step also asks a model with web search for Solana opportunities outside Superteam Earn, checks each page itself (robots.txt respected), and stores verified ones as _web finds_. Web finds sit in the feed and are never picked as Today's one ([discovery.ts](backend/src/collectors/discovery.ts), [ranker.ts:196](backend/src/ranker.ts#L196)).

</details>

<details>
<summary><b>Backend API</b>: routes and limits</summary>

| Route                               | What it returns                                                                                                                                                                                                                                                                                           | File                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `GET /brief`                        | The ranked brief for the profile in the query (`token`, `hold=SYM:usd`, `skill`, `region`, `pkg=name:major`, `replay=1`): `{now, sample, push, runnerUp, items[{event, reasons, push}]}`, at most 30 items. Unknown parameters are refused.                                                               | [brief.ts](backend/src/brief.ts)     |
| `POST /devices`, `DELETE /devices`  | Turns alerts on for a phone (its push token and the answers the ranker uses, checked field by field), or off. Once it answers that a phone is removed, only an alert already handed to Expo can still arrive, and a late sign-up request cannot bring the phone back. At most 100 phones in this version. | [devices.ts](backend/src/devices.ts) |
| `GET /events`                       | Stored events, with a cursor (`after`) that never skips or repeats a row                                                                                                                                                                                                                                  | [index.ts](backend/src/index.ts)     |
| `GET /health`                       | `ok`, whether the CoinGecko key is set, the next collector run                                                                                                                                                                                                                                            | [index.ts](backend/src/index.ts)     |
| `GET /coingecko/{price,ohlcv,pool}` | An allowlisted, D1-cached proxy for the tracked tokens and pools only                                                                                                                                                                                                                                     | [proxy.ts](backend/src/proxy.ts)     |

</details>

## Under the hood

<details>
<summary><b>One pick, explained</b>: how the ranking decides</summary>

`rank(user, events, now)` is a pure function: same profile, same events, same clock, same answer ([ranker.ts:379](backend/src/ranker.ts#L379)). Each event is gated, then scored in whole points ([ranker.ts:148](backend/src/ranker.ts#L148)):

- **Follows beat holdings.** Following a token gives 40 points. Holding it adds at most 15, reached at $1,000, so a big position cannot win on its own, and an event you only hold is never picked ([ranker.ts:27-28](backend/src/ranker.ts#L27-L28)).
- **Size and freshness.** Bigger moves and withdrawals score more; fresh events score up to 10 more over 24 hours.
- **Deadlines.** Opportunities gain up to 20 points as the deadline nears; past deadlines are dropped.
- **Bars.** An event must clear a bar to be picked (35 points, higher for opportunities, [ranker.ts:55](backend/src/ranker.ts#L55)). Market events older than 48 hours and SDK releases older than a week are not picked.
- **Reasons, not scores.** Every item carries plain sentences built where it was scored, and the runner-up gets one sentence saying why it waited.

</details>

<details>
<summary><b>The same answer every time</b>: Demo replay</summary>

`?replay=1` ranks a fixed batch of four sample events with the real `rank()` at a fixed clock, 14:05 UTC on 11 Dec ([brief.ts:81](backend/src/brief.ts#L81)). Responses carry `sample: true`, the app labels every card "Sample event for Demo replay, not live data", and no transaction or link is invented for a sample.

</details>

<details>
<summary><b>Collectors that recover</b>: the schedule</summary>

The Free Workers plan had no cron slot left, so a Durable Object alarm fires every 5 minutes and [schedule.ts](backend/src/schedule.ts) picks one collector group per tick: market (prices and liquidity) at :00, :15, :30 and :45, Superteam hourly at :05, npm four times a day, discovery at :20, :40 and :55, alerts at :10, :35 and :50. A late alarm catches up at most an hour of ticks; a tick that fails three times is given up on; any request re-arms a stopped chain ([ticker.ts](backend/src/ticker.ts)). Each run's outcome is stored in `collector_runs`.

</details>

<details>
<summary><b>A signature you can check</b>: the memo</summary>

The memo is `solbrief:v1:<eventId>:<status>`, with status `investigating`, `not_us` or `planned_migration` (the buttons _Investigating_, _Not us_ and _Planned migration_), and the event id validated before signing ([solbrief-memo.ts](app/src/features/brief/memo/solbrief-memo.ts), [format](docs/MEMO_FORMAT.md)). The card refuses to sign unless the connected RPC's genesis hash is devnet's ([devnet.ts](app/src/features/brief/devnet.ts)).

</details>

<details>
<summary><b>A notification opens the event page</b>: deep links</summary>

[use-notification-deep-link.ts](app/src/features/brief/push/use-notification-deep-link.ts) reads the event id from a tapped notification, on a cold start or in a running app, validates it, opens `/event/[id]`, ignores a repeat of the same tap, and offers **Try again** when the navigation itself fails. Loading the event is separate: the page looks for it in a brief already loaded or in the current `/brief` response ([use-brief-event.ts](app/src/features/brief/data/use-brief-event.ts)), and shows a not-found or error page when it is in neither. It is covered by tests that route through the real app layout ([app/test](app/test)).

</details>

## How Sol Brief meets the track

> Build a native Android app for Seeker that only makes sense on a phone, with Coingecko market data at its core and Solana as the backbone.

Every item the listing asks for, in its own words, with where to check it. ✅ done · 🟡 partly · ⬜ not yet.

**Requirements**

|     | The listing asks                                                       | How Sol Brief meets it                                                                                                        | Check it                                                                                                         |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ✅  | Start from an official template (`npx solana-mobile@latest create`)    | Scaffolded from `expo-kit-wallet`                                                                                             | [first commit d5bf8cc](https://github.com/jesterkeri/solbrief/commit/d5bf8cc)                                    |
| ✅  | Native Android app (Expo, React Native or Kotlin); no wrapped web apps | Expo / React Native, built as an APK by EAS                                                                                   | [app.json](app/app.json), [eas.json](app/eas.json)                                                               |
| ✅  | Working wallet flow: connect and sign through Mobile Wallet Adapter    | Connect, then sign and send a devnet memo from a market event's Team response card                                            | [brief-team-response.tsx](app/src/features/brief/brief-team-response.tsx)                                        |
| ✅  | Coingecko API at the core, attributed wherever it is shown             | Every market event comes from CoinGecko prices or onchain liquidity events; see [Attribution](#how-the-coingecko-api-is-used) | [How the CoinGecko API is used](#how-the-coingecko-api-is-used)                                                  |
| ✅  | Keep your API key out of the APK; never commit a key                   | Key is a Worker secret; the app calls only our Worker, never CoinGecko; the example settings files hold no keys               | [coingecko.ts:19](backend/src/coingecko.ts#L19), [brief-api.ts:12](app/src/features/brief/data/brief-api.ts#L12) |
| ✅  | Deployed: works against devnet or mainnet                              | Backend live on Cloudflare; signing on devnet                                                                                 | [/health](https://solbrief-backend.jesterkeri.workers.dev/health)                                                |

**Eligibility**

|     | The listing asks           | How Sol Brief meets it                                                          | Check it                                                         |
| --- | -------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| ✅  | Built during the hackathon | Everything here was built from 10 Dec 2026, starting from the official template | [commit history](https://github.com/jesterkeri/solbrief/commits) |
| ✅  | One project, one track     | Entered in this track only                                                      | [fields.md](.github/submission/fields.md)                        |

**What to submit**

|     | The listing asks                                                                                                                                                                   | Status                                                                                           | Where                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| ✅  | A public GitHub repo                                                                                                                                                               | This repo                                                                                        |                                                             |
| ✅  | An installable APK, linked from the README (a GitHub release works)                                                                                                                | Preview build from `main`, 14 Dec 2026                                                           | [Releases](https://github.com/jesterkeri/solbrief/releases) |
| ⬜  | A demo video of up to 3 minutes (YouTube, Loom or X), viewable by anyone with the link, showing the wallet flow on a Seeker, an Android device or an emulator with the Fake Wallet | To be recorded on an Android phone                                                               |                                                             |
| ✅  | README: setup steps                                                                                                                                                                | [Try it in five minutes](#try-it-in-five-minutes), [Run it locally](#run-it-locally)             |                                                             |
| ✅  | README: an `.env.example` with no real keys                                                                                                                                        | [`app/.env.example`](app/.env.example), [`backend/.dev.vars.example`](backend/.dev.vars.example) |                                                             |
| ✅  | README: a short "How Coingecko API is used" section                                                                                                                                | [How the CoinGecko API is used](#how-the-coingecko-api-is-used)                                  |                                                             |
| ✅  | README: a "How Solana Mobile is used" section                                                                                                                                      | [How Solana Mobile is used](#how-solana-mobile-is-used)                                          |                                                             |
| ⬜  | README: two to four screenshots or GIFs                                                                                                                                            | To be taken on a phone                                                                           |                                                             |
| ✅  | Coingecko API data attributed wherever it's shown                                                                                                                                  | See [Attribution](#how-the-coingecko-api-is-used)                                                |                                                             |
| ✅  | Form: project name and pitch, how Coingecko is used, how the app uses Solana, team X handles, optional Coingecko feedback                                                          | Drafted for the form                                                                             | [fields.md](.github/submission/fields.md)                   |
| ✅  | Not considered for prizes: web apps, PWAs or wrapped web apps of any kind                                                                                                          | A native Expo / React Native app, no web wrapper                                                 | [app.json](app/app.json)                                    |

**What judges look for**

|     | Criterion                                                                                           | How Sol Brief answers it                                                                                                                         | Check it                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| ✅  | Usefulness: a real problem for a specific user. Would someone use it next week?                     | One pick per brief across tokens, work and code, with its reasons, for someone who does more than one thing on Solana                            | [The problem](#the-problem), [The idea](#the-idea)                                                           |
| ✅  | Coingecko data at work: the data drives the product, and it's used well                             | Liquidity withdrawals (with their transaction, on live events) outrank bigger price headlines when you follow the pool's token                   | [Demo replay result](https://solbrief-backend.jesterkeri.workers.dev/brief?replay=1&token=JUP&hold=BONK:500) |
| ✅  | Execution: it works end to end. Judges install the APK and run the connect and sign flow themselves | The five-minute path; connect and sign run on the Demo replay's market event, since a live market event appears only when a threshold is crossed | [Try it](#try-it-in-five-minutes)                                                                            |
| ✅  | Solana integration: meaningful use of Solana through Mobile Wallet Adapter or Seeker Connect        | MWA connect and sign, SPL Memo, devnet check by genesis hash, wallet balance and activity                                                        | [How Solana Mobile is used](#how-solana-mobile-is-used)                                                      |
| 🟡  | Design and demo: clear mobile UX and a clear 3-minute story                                         | Screens are built and tested; the video is still to be recorded                                                                                  | [Everything Sol Brief does](#everything-sol-brief-does)                                                      |
| ✅  | Does it only make sense on a phone?                                                                 | The wallet signs on the phone through MWA, the Seeker features read the device's wallet, and a tapped notification opens its event page          | [How Solana Mobile is used](#how-solana-mobile-is-used)                                                      |

**Bonus**

|     | The listing asks                  | Status                                                                | Check it                                                                                               |
| --- | --------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ✅  | The Seeker Genesis Token          | A "Seeker verified" chip when the connected wallet holds it           | [use-has-seeker-genesis-token.ts](app/src/features/wallet/data-access/use-has-seeker-genesis-token.ts) |
| 🟡  | SKR                               | The wallet's `.skr` domain is shown; the SKR token itself is not used | [use-get-primary-skr-domain.ts](app/src/features/wallet/data-access/use-get-primary-skr-domain.ts)     |
| ⬜  | Ready to submit to the dApp Store | Not submitted; the APK is an EAS release build                        |                                                                                                        |

## Proof

- **Live backend.** [`/health`](https://solbrief-backend.jesterkeri.workers.dev/health) shows the key is configured and when collectors run next. Collectors have run live since 14 Dec 2026; a live [work brief](https://solbrief-backend.jesterkeri.workers.dev/brief?skill=Video&skill=Writing&region=Nigeria) returns Superteam opportunities from the live collector.
- **Real CoinGecko data, stored.** The live event store shows what the collectors read from CoinGecko: [price readings](https://solbrief-backend.jesterkeri.workers.dev/events?type=price_move&limit=10) (read every 15 minutes, stored once per token, 6-hour window and move bucket), and [liquidity withdrawals](https://solbrief-backend.jesterkeri.workers.dev/events?type=liquidity_withdrawal&limit=10) from the tracked pools, each with its transaction signature. Small moves and withdrawals are stored but stay below the line, so they do not appear in a brief.
- **Tests.** Backend: 129 Vitest files, 482 passed and 1 skipped. App: 208 Node tests, and 128 Jest tests through the real screens and router passed, 1 skipped. All run offline in [CI](.github/workflows/ci.yml) on every push.

## Code map

```
app/                        Android app (Expo, React Native)
  src/app/                  Routes: tabs Brief, Wallet, Settings; event/[id]
  src/features/brief/       The brief: setup, feed, event card, replay, team response
    data/                   GET /brief client, profile, event wording
    memo/                   The solbrief:v1 memo format
    push/                   Alerts on this phone, push token and notification deep link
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
.github/workflows/ci.yml    CI: typecheck, lint, format and every test, both packages
.github/submission/         The hackathon form answers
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

| Setting               | Where                   | What it turns on                                                |
| --------------------- | ----------------------- | --------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL` | app (`.env` or EAS env) | The backend the app reads its brief from. Public, not a secret. |
| `COINGECKO_API_KEY`   | Worker secret           | CoinGecko collectors and the proxy                              |
| `OPENROUTER_API_KEY`  | Worker secret, optional | The daily discovery of web finds                                |

## Honest limits

- **Alerts have room for 100 phones.** The Free Workers plan gives each run 10 ms of CPU, so a run checks 25 phones; the app says so when it is full. An alert is sent at most once: if the push service fails, it is not retried.
- **Team responses are not verified or read back.** Anyone's wallet can sign a note, and the app does not yet read notes back onto the card; it says so on the card.
- **Twelve tokens, and a tracked pool for three of them (JUP, BONK, SOL).** The pools are smaller ones that CoinGecko's `liquidity_events` endpoint supports, so live withdrawals over $25,000 are rare; the Demo replay shows one.
- **The live brief starts from 14 Dec 2026.** Earlier events were not collected, so a fresh live brief can be quiet. On 15 Dec JUP fell 11.2% in 24 hours and became the first live CoinGecko event a brief ranked; no withdrawal had reached $25,000 by then. The readings are stored and public at [`/events`](https://solbrief-backend.jesterkeri.workers.dev/events).

## License

The app keeps the template's [Apache License 2.0](app/LICENSE).
