# Sol Brief backend

Cloudflare Worker + D1 + a Durable Object alarm (no cron trigger). Collects CoinGecko, Superteam Earn and npm data into one `events` table and serves it. No keys in code: the CoinGecko Analyst key is the Worker secret `COINGECKO_API_KEY`.

## Local

    cd backend && npm install
    npx wrangler d1 migrations apply solbrief --local
    cp .dev.vars.example .dev.vars        # then put the key in .dev.vars (gitignored); optional locally
    npm run dev                            # wrangler dev --local --test-scheduled
    curl localhost:8787/health
    curl "localhost:8787/events?type=opportunity&limit=5"
    curl "localhost:8787/brief?replay=1&token=JUP&hold=BONK:500"   # Demo replay, no key needed

`GET /health` arms the ticker (`src/ticker.ts`): a Durable Object alarm every 5 minutes. `src/schedule.ts`
picks one collector group per tick: market (CoinGecko prices + liquidity, needs the key) at :00/:15/:30/:45,
Superteam at :05 hourly, npm at :25 four times a day, discovery at :20/:40/:55, the push sender at :10/:35/:50.

`npm test` and `npm run typecheck` need no network.

## Provisioning (one time)

    cd backend
    npx wrangler login
    npx wrangler d1 create solbrief                 # copy database_id into wrangler.toml
    npx wrangler d1 migrations apply solbrief --remote
    npx wrangler secret put COINGECKO_API_KEY       # paste the key at the prompt
    npx wrangler secret put OPENROUTER_API_KEY      # optional: the daily discovery agent (use a key with a low monthly limit)
    npx wrangler deploy

Free plan: CPU is 10 ms per invocation. Parsing is small, but if a collector ever hits "exceeded CPU", Workers Paid ($5/mo, 30 s CPU) fixes it.

## Endpoints

- `GET /health`
- `GET /brief?token=..&hold=SYM:usd&skill=..&region=..&pkg=name:major[&replay=1]`: the ranked brief for that profile (`src/brief.ts`, ranking in `src/ranker.ts`). Unknown parameters, or a repeated `region` or `replay`, get 400; `token`, `hold`, `skill` and `pkg` may repeat. `replay=1` ranks a fixed sample batch at 14:05 UTC on 11 Dec.
- `GET /events?after=<seq>&since=<iso, stored at or after>&type=<price_move|liquidity_withdrawal|opportunity|sdk_major>&limit=<1..100, default 50>`. `GET /events?id=<event id>` gives that one event (`{event, now}`), or 404. Every row carries `seq` and `storedAt`. To poll, pass the largest `seq` you have as `after`: rows come oldest first and none is ever skipped or repeated (seq is assigned in commit order). Without `after`: newest observed first.
- `POST /devices` `{token, profile, replaces?}` and `DELETE /devices` `{token}`: turns alerts on for a phone, or off (`src/devices.ts`). The `x-change` header is the app's own count of its requests; one that is not higher than the last applied for that token is refused (409, with that number in `after`), and so is one with no number for a phone that sends them. That number is kept for every phone with alerts on and for the last 500 without. `replaces` is the phone's earlier push token: the new one takes its place and its alert history, or is refused if that one was turned off. `DELETE` waits up to 8 s for an alert being sent, then answers 202. `POST` also says whether the last alert failed or is not known to have gone out (`lastAlertFailed`). Full at 100 phones (503). `src/push.ts` sends each phone the one event the ranker picks, at most one per 30 minutes and never the same event twice.
- Known limit: the Superteam collector reads at most 3 pages of 50 open listings per run (7 were open on 2026-12-10).
- `GET /coingecko/price?ids=bonk,jupiter-exchange-solana`, `/coingecko/ohlcv?pool=<tracked>&timeframe=hour&aggregate=1` (100 candles), `/coingecko/pool?pool=<tracked>`. Allowlist only, tracked pools/ids only, and any allowed `ids` get the full list of watched tokens, cached in D1 (60 s / 300 s / 60 s); a failed upstream call is cached for 30 s. A 30 s lease row in D1 lets one Worker instance refresh an entry at a time; the others give the answer that has just run out (up to 5 minutes, `x-cache: STALE`) or wait for the new one.

Event ids: `<pm|lw|op|sdk>_<32 hex>`, SHA-256 of the natural key (price move: coingecko id + 6 h UTC window + move bucket; withdrawal: pool + tx signature; opportunity: listing slug, or `web` + page URL for a web find; sdk: package + major).

## Starter tokens

`src/config.ts` holds the list the server uses; the app's copy is in `app/src/features/brief/data/profile.ts`, and a test keeps the two the same. SOL is PROVISIONAL. The liquidity-events endpoint only supports PumpSwap and Meteora DAMM v2 pools, so the tracked JUP and BONK pools are small long-tail pools; re-pick with the CoinGecko key if a better supported pool exists.

## Not built

- Solana jobs (jobs.solana.com): Getro's Terms of Use (https://www.getro.com/terms, v3.1 June 2025) forbid "crawls, scrapes or spiders" and the site answers 403 to plain requests. Getro offers a paid API (api@getro.com). Fallback: Superteam "project" listings.

## Discovery agent (runs three times an hour, one OpenRouter call a day)

Each run does one small job, sized for the Free plan's 10 ms of CPU (not measured on Workers; the timing tests are wall-clock guards against a blowup, see `test/support/budget.ts`): verify the oldest queued
candidate (one robots.txt, the first 128 KB of one page), or, when the queue is empty and 23 hours have
passed, make the day's single OpenRouter call and queue what it proposes. One OpenRouter call (`anthropic/claude-haiku-5.5` with Exa web search) proposes open Solana
hackathons and bounties from anywhere on the web. Nothing it says is trusted. An item is stored only if the Worker
itself fetches the page (robots.txt permitting; superteam.fun, devpost.com, x.com, twitter.com and jobs.solana.com
are never fetched), finds "Solana" on it, finds the quoted deadline sentence on it, and the quote names the claimed
date (and its year, if the quote states one); robots.txt `*` and `$` rules are honoured; hosts with a trailing
dot or an internal-only name are refused; the title shown is the page's own `<title>`. Stored as `type: opportunity`, `evidence.source: "web"`, `evidence.foundBy` = the model. The label (hackathon or
bounty) must be the page's own word, and `evidence.prizeText` is kept only if the page states it verbatim. Without `OPENROUTER_API_KEY` the run is recorded as failed ("missing
OPENROUTER_API_KEY") and nothing is fetched.

Superteam opportunities carry `evidence.sponsor`, `evidence.sponsorVerified`, and `evidence.superteamChapter: true`
when a verified Superteam chapter posted the listing itself (Superteam's own `sponsor.chapter` link, not a name match).
