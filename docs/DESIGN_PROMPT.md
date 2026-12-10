# Design prompt: Sol Brief (native Android app)

Paste everything below the line into Claude Design.

---

Design the screens of **Sol Brief**, a native Android app (Expo / React Native) for the Solana Seeker phone. It is built for the CoinGecko x Superteam hackathon, Seeker Mobile Apps track. Judges install the APK on an Android phone, so this is a phone app, not a website. Design at 412 x 915 (S25 Ultra logical size) and check that nothing breaks at 360 wide.

## What the product is
"Sol Brief tells you what matters in Solana today, based on what you do, what you follow and what you hold, and only notifies you about what matters most to you."
Close line: "Only Solana, and only what matters to you."
The product is the DECISION: which one event earns the single notification, what waits quietly in the feed, and when to stay silent. Every card says WHY it won in plain words, and names one runner-up that waited and why. Reasons, never raw scores.

Who uses it: one person can be a creator, a DeFi farmer and a developer at once. The demo uses three labelled profiles on the same events: Creator (video skills, Nigeria), Farmer (follows the JUP pool, holds BONK), Developer (repo declares @solana/kit 2.x).

## Screens (keep to these five)
1. **Connect**: connect a Solana wallet through Mobile Wallet Adapter. One clear button. Short line on what Sol Brief does. Show the connected address (shortened) once connected.
2. **Setup**: tap-to-follow 3 starter tokens (JUP, BONK, a third TBD), each with its one tracked pool; skills (chips, multi-select); region; remote OK yes/no; optional public GitHub repo URL; optional Superteam username ("pre-fill my skills"). Every optional field visibly optional. No swipe deck.
3. **Feed**: one TOP card (the event that won, or a calm "Nothing needed you today" state when the window was silent), then a quieter list of the rest, each with a one-line reason.
4. **Event card detail**: the most important screen. Sections:
   - Headline + event type + original time ("Observed 14:02 UTC, 9 Dec").
   - **What CoinGecko observed**: the evidence. For a liquidity withdrawal: amount in USD, share of pool liquidity, pool name, original transaction signature (shortened, tappable to explorer). For a price move: % move over 24h and a small sparkline. For a bounty: reward, deadline countdown, skills asked, eligibility ("not specified" when the listing leaves it open). For a job: company, role, work mode, location, posted date. For an SDK release: "Your repo declares @solana/kit ^2.1.0. A newer major (3.x) is available." with a release-notes link.
   - **Why this reached you**: 1 to 2 plain sentences, e.g. "You follow JUP and this pool lost 7% of its liquidity in one transaction."
   - **What waited**: one runner-up line, e.g. "The BONK move was bigger, but you don't hold BONK, so it stayed in your feed."
   - **What the maintainer said**: empty state, or a signed status ("Planned migration" / "Investigating" / "Not us") with signer address and memo transaction link. A button "Sign a team update" for the judge sandbox (opens wallet). This line must look clearly separate from the CoinGecko evidence: one is observed data, the other is a signed claim.
   - Attribution footer.
5. **Settings**: switch demo profile (Creator / Farmer / Developer, clearly labelled "Demo"), "Demo replay" button, "Get devnet SOL" helper, notification test, cluster (devnet).

Also design the **Android notification** itself (title + body, one line each) for the three demo winners: an opportunity, a Superteam bounty (Creator), a JUP pool withdrawal (Farmer), and the silent window (no notification, show what the feed says instead).

## Hard rules
- **"Data by CoinGecko API"** attribution is visible on every screen and card that shows CoinGecko data (feed, event detail, setup token list). Small but legible, not hidden.
- Copy says "notify" / "notification". Never "interrupt", "alert storm", "AI", or hype words. No em dashes in any copy. Plain, short sentences.
- Show only real-looking structure, no fake numbers presented as live. Where you need sample values, label the frame "sample".
- Light AND dark themes, both first class. High contrast; the Seeker is used outdoors.
- Touch targets at least 48 dp. One-handed use: primary actions in the lower half.
- Out of scope, do not design: swipe deck, categories, trending, chat, widgets, morning digests, portfolio charts, multi-chain anything.

## Feel
Calm and confident: a briefing, not a trading terminal. The top card should feel like the one thing worth your attention; the quiet list should feel quiet. Solana-only identity without using the Solana logo or the word "Solana" in the app name (trademark): "for Solana" is fine in copy. Avoid the generic crypto look (neon gradients on black, glassmorphism, coin icon soup).

## How it gets built (constraints for the code)
The app is Expo SDK 58, React Native 0.88, expo-router, styled with **Uniwind** (Tailwind classes on RN components) and **heroui-native** components. If you produce code, produce React Native components in that stack (no DOM elements, no web-only CSS), as presentational components that take props and hold no data fetching, in `app/src/features/brief/ui/`. Wallet, push, memo signing and data loading already exist and stay as they are; they will be wired to your components. Deliver design tokens (colors for both themes, type scale, spacing, radii) in one file. If you can only produce a visual prototype, make it pixel-exact with the tokens listed so it can be ported.

Props the event card receives (shape to design against):

```ts
type EventType = 'price_move' | 'liquidity_withdrawal' | 'opportunity' | 'sdk_major'
type EventCardProps = {
  id: string
  type: EventType
  headline: string
  observedAt: string            // ISO, original timestamp
  evidence: {
    source: 'coingecko' | 'superteam' | 'npm'
    listingType?: 'bounty' | 'project'   // opportunity: label it 'Opportunity', this is a small tag
    amountUsd?: number
    pctOfPool?: number
    pctMove?: number
    sparkline?: number[]
    txSignature?: string
    url?: string
    deadline?: string            // opportunities
    reward?: { amount: number; token: string; usd?: number }
    skills?: string[]
    eligibility?: string         // 'not specified' when open
    declaredRange?: string       // sdk_major, e.g. '^2.1.0'
    latestMajor?: string         // sdk_major, e.g. '3.x'
  }
  whyItWon: string
  runnerUp?: string
  maintainerUpdate?: { status: string; signer: string; txSignature: string }
  isTop: boolean
}
```
