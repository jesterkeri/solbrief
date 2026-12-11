# Sol Brief preview: features still missing (checked 12 Dec 2026)

**Status, end of 12 Dec: every item below is approved or done. The design pass is complete; next is porting to the React Native app.**

Checked the preview (`preview/index.html`) against the approved app card (`SEEKER_BRIEF_APP_CARD.md` v4), the track rules (`SEEKER_TRACK_RULES.md`) and the design prompt (`docs/DESIGN_PROMPT.md` in the app repo). Submission is 15 Dec, 23:59 UTC.

## Missing, and the card or the rules require it

1. **APPROVED 12 Dec (as "Team response", with a labelled Demo strip for signing). Signed team update on the event page.** A "What the maintainer said" section, kept visibly separate from the CoinGecko evidence: an empty state, then a signed status ("Planned migration" / "Investigating" / "Not us") with the signer address and the memo transaction. Plus a "Sign a team update" button that opens the wallet (MWA, devnet SPL Memo). This is the required Solana feature and the climax of the demo (2:15). Nothing in the preview yet.
2. **APPROVED 12 Dec. Demo replay.** A button for judges that replays the 4-event batch, so they get the same result on any day. The card lists it as MUST. Missing.
3. **DONE 12 Dec. Transaction signature on the withdrawal.** "What CoinGecko observed" should show the original tx signature, shortened and tappable. Today there's only a "View the withdrawal on Solscan" link. The card calls this the deepest card in the demo.
4. **APPROVED 12 Dec (event page only). "What waited" on the event page.** One runner-up line, for example "The BONK move was bigger, but you don't hold BONK, so it stayed in your feed." The card says every card shows why it won and what waited. It's gone from the Brief (Joshua: "this seems unnecessary"), but the event page is where the card puts it. Needs Joshua's call.
5. **APPROVED 12 Dec. Solana jobs** (plus opportunities and jobs now open as full pages). Job cards from jobs.solana.com: title, company, skills, remote or on-site, location, posted date, and pay when public. No deadline, so they rank on fit and freshness. Setup asks about jobs, but no job card exists anywhere.
6. **APPROVED 12 Dec. Settings, demo and devnet tools.**
   - The two notification subscriptions, **New hackathons** and **New opportunities**.
   - A **Demo replay** entry.
   - **Get devnet SOL**.
   - **Send a test notification**.
   - The cluster (Devnet).

   Today Settings has a single Notifications switch.
7. **APPROVED 12 Dec. Android notification designs** (Settings > Demo > All notifications). The notification itself (title and body, one line each) for:
   - the winning events: the creator's bounty and the farmer's pool withdrawal
   - the silent window, where no notification is sent and the feed says so instead
   - a new hackathon from the subscription
   - the follow reminders
8. **DONE 12 Dec. Follow reminders: "when it ends".** The design prompt lists four reminders: halfway, 24 hours left, 1 hour left, and when it ends. The Following page shows the first three.

## Smaller gaps

- **DONE 12 Dec. Original time format.** The prompt says "Observed 14:02 UTC, 9 Dec". The preview says "Today, 14:02 UTC".
- **DONE 12 Dec on the opportunity page. Web-found deadlines.** These should quote the source page's own sentence, for example "Submissions close December 20, 2026". The preview says "As stated on the listing".
- **Signing step.** Judges must connect and sign with MWA. The only signing step in the app is the team update in item 1, so the demo can't show a signature until that exists.

## Built, but the card had listed it as out of scope

Joshua asked for these during design, so they stay. They're listed here only because they cost build time before 15 Dec:

- Discover: Trending, Top movers and category chips
- Holdings: portfolio card and charts
- The swipe deck on the Brief

## Joshua's decisions that override the earlier docs

- **CoinGecko credit:** shown only next to CoinGecko numbers, and not on the setup token list (the prompt had it there).
- **No persona labels anywhere** (the prompt wanted a "Demo" profile switch in Settings). If the demo needs a profile switch, it needs a label that isn't a persona.
- **Up to 3 tokens:** the limit applies at signup only.
