# Sol Brief: onboarding flow (v4, approved by Joshua, 11 Dec 2026; wallet made optional the same day)

**Wallet is optional (Joshua, 11 Dec 2026).** These words are his: "connect wallet should be optional but users can still track tokens", "the intro screen can say connect wallet or continue without", "if they want to track their assets then they connect wallet in the holdings tab".
- Intro: primary "Connect wallet", secondary "Continue without a wallet". Both lead to the same setup.
- The first group is now **Tokens and assets**. Tokens work without a wallet: the token page lists popular Solana tokens (searchable, any token), no values shown. With a wallet connected, the person's own holdings come first, biggest first, with values.
- Token step UI (approved 11 Dec): album-cover cards (each token's CoinGecko logo full bleed) fanned on the rim of a liquid-glass wheel at the bottom; the thumb turns the wheel, one card per detent; Solana (or the biggest holding) starts in the middle; the button on the glass follows the centred token; up to 3.
- Developer step (APPROVED 11 Dec; from the build session's recommendation, which Joshua passed on): "Which SDKs do you use?" with five tap-to-select chips (Solana Kit, web3.js, Anchor, Mobile Wallet Adapter, SPL Token; these are the five SDKs the backend already checks on npm). Continue needs one; Skip in the top bar is the "I don't build" path. Optional underneath: "Or fill this in from a repo" expands a public GitHub repo field; a valid repo ticks the SDKs its package.json declares and shows the declared version (e.g. @solana/kit ^2.1.0, 3.x is out). The Developer demo profile keeps its repo.
- Farming, NFTs and Staking need a wallet. With no wallet their rows say "To watch your pools / NFTs / stake, connect a wallet in the Holdings tab." The choice is kept and starts working once a wallet is connected in Holdings.
- Other places that need a wallet are the Holdings tab and "Sign a team update" on an event card (docs/DESIGN_PROMPT.md, 3ebfa16). The prompt still says the wallet is asked for "only in two places"; the intro's optional Connect is a third, so that line needs updating.

v4: three GROUPS, with related options as sub-choices inside each group's step (Joshua: "there are more than 3 types of users", "some options relate to others so should be under the same selection").

| Group (first screen) | Sub-choices (inside its step) | Steps it adds |
|---|---|---|
| **My assets** | Tokens (big price moves; pick up to 3 from the wallet), Farming (liquidity pulled from pools you're in; pools read from the wallet), NFTs (floor moves; collections read from the wallet), Staking (your validator changes commission or goes down) | Your assets |
| **Work and opportunities** | Bounties and projects, Jobs (jobs.solana.com), Hackathons and grants | Your skills (sub-choices at the top, Superteam pre-fill, skills), Where you can work |
| **Developer updates** | (none) | Your repo (skippable) |

General Solana news is not offered (no data source in the build plan; conflicts with "only what matters to you"). Every sub-choice needs its data wired in the backend: NFTs (CoinGecko NFT data), staking (Solana RPC: validator commission and delinquency), jobs (jobs.solana.com) are new compared with the brief card.

The v3 notes below are kept for history; where they differ, the table above wins.

v3: one setup flow, and what the person ticks decides which parts of it they see (Joshua, 11 Dec). Anyone can tick any mix; nobody is filed under one role. Someone who doesn't tick developer never sees the repo step; someone who doesn't tick creator never sees skills or location; someone who ticks all three sees all of it. The feed then carries every kind they ticked.

Flow only. No layout or styling here. Screens get designed from this one at a time after it is approved.

## 1. Frame

**Problem.** After connecting, the current setup jumps straight to "pick tokens". A new person does not yet know what Sol Brief does, is asked things that may not apply to them (a developer asked about tokens, a farmer asked about skills), and the tokens shown (JUP/SOL, BONK/SOL, RAY/SOL) leave out SOL itself and do not use USDC pools.

**What changes if solved.** In about a minute the person understands the deal (we watch, we pick the one thing, we say why), tells us what they hold, what they do and where they can work, allows notifications on purpose, and lands on a first brief that already feels like theirs. Steps that are optional say so and can be skipped.

**Appetite.** Hackathon: one day of design and build. Submission 15 Dec.

**No-gos.** No swipe deck, no category browsing, no tutorial carousel, no account or email.

**Context scenarios (no interface).**
- *Creator, Lagos.* Makes short videos about Solana projects. Wants paid work that fits video and is open to Nigeria, and does not want to read every listing on Superteam Earn.
- *Farmer.* Holds SOL and JUP and provides liquidity. Wants to know the moment a pool they rely on loses a lot of liquidity, not every price wiggle.
- *Developer.* Ships a dapp on @solana/kit 2.x. Wants to hear when a new major version lands that their repo is behind on, and nothing else.
- One person can be all three.

## 2. Objects and vocabulary

| Object | What it is | Defined by |
|---|---|---|
| Profile | What you told Sol Brief about you | interests, follows, skills, region, remote, repo, Superteam username |
| Interest | A kind of update the person wants | Tokens I hold, Creator work, Developer updates |
| Token | A token you hold or follow | symbol, name |
| Pool | The one pool Sol Brief watches for a token | pair against USDC (SOL/USDC, JUP/USDC, BONK/USDC) |
| Skill | A kind of work you do | Superteam skill name |
| Repo | A public GitHub repo whose package.json we read | URL |
| Notification permission | Android permission to notify | allowed / not allowed |

Vocabulary (one word, one meaning): **follow** (not track, watch-list or subscribe), **notify / notification** (never alert), **brief** (the feed), **pool** (not pair or market), **skills** (not tags).

Tokens come from the **connected wallet**: the step lists what the person holds, and they pick **up to 3** to be notified about (Joshua, 11 Dec). Each picked token gets its **USDC** pool watched where one exists. If the wallet holds nothing we can read (for example an empty devnet wallet in the judge demo), the step falls back to popular Solana tokens: **SOL, JUP, BONK**, each with its USDC pool. (Builder note: tracked pools must be the USDC pools; the wallet holdings read moves from "if early" to required for this step.)

## 3. The journey

One flow. Step 2 asks what to watch; each later step appears only if its interest was ticked. Back is always available and keeps answers.

```mermaid
flowchart TD
  C[Connect wallet] --> W[How Sol Brief works]
  W --> I[What should we watch for you?]
  I -->|Tokens I hold ticked| T[Pick up to 3 tokens]
  I -->|else, Creator work ticked| S[Your skills]
  I -->|else, Developer updates ticked| G[Your repo]
  T -->|Creator work ticked| S
  T -->|else, Developer ticked| G
  T -->|else| N
  S --> P[Where you can work]
  P -->|Developer updates ticked| G
  P -->|else| N
  G --> N[Allow notifications]
  N --> B[Your first brief]
  S -.->|Skip for now| P
  G -.->|Skip for now| N
  N -.->|Not now| B
```

| # | Place | Shown when | Asks | Primary CTA | Other |
|---|---|---|---|---|---|
| 1 | How Sol Brief works | always | nothing, it explains | Continue | Back |
| 2 | What should we watch for you? | always | interests, one or more | Continue (needs one) | Back |
| 3 | Pick up to 3 tokens | Tokens I hold | which held tokens to be notified about | Continue (needs one) | Back |
| 4 | Your skills | Creator work | skills; fast path: pre-fill from Superteam | Continue | Skip for now, Back |
| 5 | Where you can work | Creator work | region, remote | Continue | Back |
| 6 | Your repo | Developer updates | public GitHub repo | Continue | Skip for now, Back |
| 7 | Allow notifications | always | Android notification permission | Allow notifications | Not now |
| 8 | Your first brief | always | nothing | (lands in the feed) | |

Progress counts only the steps this person will see (ticking all three: 6 steps from "What should we watch" to notifications; developer only: 3).

## 4. Copy, per step

**1. How Sol Brief works**
- Heading: "Here's how it works"
- Three short beats:
  1. "We watch what you hold, follow and do on Solana."
  2. "When something matters, we notify you about the one thing that matters most."
  3. "Every card tells you why it reached you, and what waited."
- CTA: "Continue"

**2. What should we watch for you?**
- Heading: "What should we watch for you?"
- Helper: "Pick any. You'll only set up what you pick."
- Options (multi-select):
  - "Tokens I hold": big moves and liquidity changes in up to 3 of your tokens
  - "Creator work": bounties and projects that fit your skills
  - "Developer updates": new major versions of Solana SDKs your repo uses
- CTA: "Continue"

**3. Pick up to 3 tokens**
- Heading: "Pick up to 3 tokens"
- Helper: "These are in your wallet. We'll notify you about big moves in the ones you pick."
- List: every token the wallet holds that CoinGecko knows, largest holding first. Each shows its name and the pool we watch ("JUP/USDC pool"), or "Price moves only" when it has no USDC pool we can watch.
- Counter: "2 of 3 picked". At 3, the rest dim and the helper reads "You can pick up to 3. Unpick one to swap."
- Empty wallet fallback: heading stays; helper reads "We didn't find tokens in this wallet yet. Pick from popular Solana tokens." List shows SOL, JUP, BONK.
- Footer: "Data by CoinGecko API"
- CTA: "Continue"

**4. Your skills**
- Heading: "What kind of work do you do?"
- Fast path first: "Have a Superteam profile? Pre-fill from Superteam" (opens a small sheet: username field, "Pre-fill" button).
- Then the skill options.
- CTA: "Continue" · secondary: "Skip for now" (opportunities then match on region only)

**5. Where you can work**
- Heading: "Where can you work?"
- Region (pre-filled from Superteam if used) · Remote: "Open to remote" / "Local only"
- CTA: "Continue"

**6. Your repo**
- Heading: "Connect a repo"
- Helper: "Paste a public GitHub repo. We read its package.json and notify you when a Solana SDK you use has a new major version."
- CTA: "Continue" · secondary: "Skip for now"

**7. Allow notifications**
- Heading: "One notification, only when it matters"
- Helper: "Sol Brief sends at most one notification at a time, and stays silent when nothing needs you."
- CTA: "Allow notifications" (opens Android's own permission prompt) · secondary: "Not now"

**8. Your first brief**
- Lands in the feed. If notifications were not allowed, the feed shows a quiet line: "Notifications are off. Turn them on in Settings."

## 5. States and edge cases

| Place | Case | What happens / copy |
|---|---|---|
| Interests | none ticked | Continue stays inactive; helper reads "Pick at least one." |
| Interests | person goes back and unticks one | its steps drop out of the flow; answers already given are kept in case they tick it again |
| Tokens | none picked | Continue stays inactive; helper reads "Pick at least one." |
| Tokens | wallet holdings loading | the list shows placeholder rows in the same shape until holdings arrive |
| Tokens | wallet is empty, or holdings can't be read | fallback list (SOL, JUP, BONK) with the "We didn't find tokens in this wallet yet" helper; not shown as an error |
| Tokens | 3 already picked | other tokens dim; tapping one shows "You can pick up to 3. Unpick one to swap." (a limit, not an error) |
| Tokens | token has no USDC pool we can watch | still pickable, labelled "Price moves only" |
| Tokens | wallet holds many tokens | largest holdings first; long lists scroll, no search needed for the demo |
| Skills | Superteam username not found | "We couldn't find that Superteam profile. Check the username, or pick your skills below." |
| Skills | Superteam profile is private | "That profile is private, so we can't read it. Pick your skills below." |
| Skills | pre-fill worked | "Filled in from your Superteam profile. Change anything." |
| Repo | not a GitHub URL | "That doesn't look like a GitHub repo link." (checked when the field loses focus, not while typing) |
| Repo | repo is private or missing | "We can't see that repo. It needs to be public." |
| Repo | no package.json, or no watched Solana SDK in it | refusal, not an error: "We didn't find a Solana SDK we watch in this repo. You can still continue." |
| Notifications | person taps Not now, or Android denies | continue to the brief; Settings keeps a "Turn on notifications" action |
| Any step | Back | returns to the previous step with answers kept |
| Any step | app closed mid-way | reopening resumes at the same step with answers kept |
| Any answer | person wants to change it later | Settings lets them edit interests and every answer; ticking a new interest there opens its setup |

## 6. Heuristic check

- Nobody sees setup for something they didn't tick; the optional steps (skills, repo) say so and can be skipped.
- The one thing the product is about (notifications) gets its own step, with the reason stated before Android asks.
- Pre-fill from Superteam moved from a bottom field to the start of the skills step, so it saves typing instead of arriving after the person already picked.
- Nothing traps: Back everywhere, Skip on the only optional step, Not now on notifications.
- No tutorial carousel: one explanation screen, three lines, then straight into questions.

## 8. Outside setup: Holdings, a tab in the nav (Joshua, 11 Dec)

Reading the wallet in setup means the app also has a **Holdings** tab: everything the connected wallet holds, **all tokens and all NFTs**. It is a tab in the bottom nav, not the main page and not part of setup.

- Bottom nav: **Brief** (main, opens first), **Holdings**, **Settings**.
- Setup's token step lists **fungible tokens only** (NFTs are never offered there) and only asks which up to 3 to be notified about.
- Holdings shows tokens (name, amount, value in USD from CoinGecko, and a "Notified" mark on the up to 3 you picked) and NFTs (image, name, collection). The list itself has no charts.
- **Tapping a token opens its token page** (Joshua, 11 Dec): a price chart from CoinGecko (24h, 7d, 30d, 1y), current price and 24h change, your amount and its USD value, the USDC pool we watch with its liquidity, and a "Notify me about this token" switch (no cap after signup: people pick 3 at signup and can add as many as they like later, Joshua 12 Dec). Tapping an NFT opens a simple detail: image, name, collection.
- From Holdings a person can change which tokens they're notified about. The cap of 3 applies at signup only (Joshua 12 Dec).
- "Data by CoinGecko API" on any value shown there.
- Order of design work: Feed, then Event detail, then Holdings, then Settings and notifications.

## 7. Open for Joshua

1. The three interest names: "Tokens I hold", "Creator work", "Developer updates"?
2. Tokens from the wallet, pick up to 3, with SOL, JUP, BONK as the fallback for an empty wallet?
3. Skills skippable inside Creator work, or required once ticked?
4. Holdings as a nav tab (Brief, Holdings, Settings), designed after Feed and Event detail?
