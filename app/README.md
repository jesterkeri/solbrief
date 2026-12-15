# Sol Brief app

The Android app of [Sol Brief](../README.md): an Expo development-client app, scaffolded from Solana Mobile's official `expo-kit-wallet` template. It uses [@solana/kit](https://www.solanakit.com/) and [@wallet-ui/react-native-kit](https://wallet-ui.dev/) for Mobile Wallet Adapter, its own screen kit (`src/features/brief/ui/brief-ui.tsx`) for the interface, and [HeroUI Native](https://heroui.com/docs/native) with [Uniwind](https://uniwind.dev/) for messages and theme.

## What it does

- **Setup** starts with a wallet (optional), asks what to watch (tokens, work, SDKs) and stores the profile on the phone (MMKV). If you turn alerts on, the answers that pick your one thing are also kept on the server until you turn them off; your name never is.
- **Your brief** sends that profile as the query of `GET /brief` to the backend (`src/features/brief/data/brief-api.ts`) and shows _Today's one_ and the rest, each with its reasons. Live CoinGecko prices of the followed tokens come from the backend's `GET /coingecko/price` (`src/features/brief/data/prices-api.ts`).
- **Event** cards show the evidence and, on market events, a **Team response** card that signs and sends a devnet SPL Memo `solbrief:v1:<eventId>:<status>` through Mobile Wallet Adapter, after checking the cluster is devnet by its genesis hash.
- **Demo replay** (Settings) ranks a fixed sample batch for four example people.
- **Wallet** connects and disconnects, shows balance and recent activity for the selected cluster, the wallet's primary `.skr` domain and a "Seeker verified" chip when it holds a Seeker Genesis Token.
- **Notifications**: tapping a Sol Brief notification opens its event page (`src/features/brief/push`), also when the event has left the brief since (it is read by id from `GET /events?id=`, beside the current brief). Alerts are off until the user turns them on, from the brief or in Settings (`push/alerts.ts`); the backend then sends the one event its ranking picks, at most one every 30 minutes and never the same event twice.

## Run it

```bash
npm ci
cp .env.example .env     # EXPO_PUBLIC_API_URL = the backend base URL (public, not a secret)
npm run android          # development build on a device or emulator (not Expo Go)
npm test                 # node tests, then Jest screen tests
```

For alerts, save the `google-services.json` of your own Firebase project (package `com.solbrief.app`) in this folder; on EAS it is the file variable `GOOGLE_SERVICES_JSON`. Without it a local build works with alerts unavailable, and an EAS build fails.

APKs are built with EAS (`eas.json`: `development`, `preview` and `production` profiles, all `apk`).

## Network notes

- Devnet is the default cluster. Mainnet and Localhost stay disabled until you add an RPC URL in Settings > Cluster.
- The `.skr` domain and Seeker Genesis Token lookups always read from mainnet through `https://api.mainnet-beta.solana.com`, whichever cluster is selected.
- `.agents/` and `.claude/` hold the Solana Mobile agent skills installed with the template. They are documentation for coding agents, not app code, and are not in the APK.
