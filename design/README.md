# Sol Brief design

The approved screen design for Sol Brief, built as one clickable HTML phone. This is the source of truth for the React Native screens in `app/src/features/brief/ui/`.

## Run the preview

```bash
python3 -m http.server 4385 -d design/preview
```

Open http://localhost:4385. The controls outside the phone switch Dark/Light, 412/360 width, wallet / no wallet, the sample person, a normal or quiet day, and restart setup. All data in it is sample data.

The preview has no saved state: a refresh starts again at Connect. The real app keeps state.

## Files

- `preview/index.html`: every screen, its CSS and its JS in one file.
- `preview/kit/`: inked Slush-style objects and the purple tube art (made by `tools/slush_kit.py`).
- `preview/art/`: 3D art made in ChatGPT (bell on How it works and Notifications).
- `preview/tokens/`: token logos from CoinGecko.
- `preview/brand/solana/`: official Solana logotype and mark from solana.com/branding.
- `ONBOARDING_FLOW.md`: the setup flow, steps, states and copy.
- `FEATURE_GAPS.md`: features checked against the app card and track rules; all approved or done.
- `ART_DIRECTION.md`, `CONNECT_ART_PROMPT.md`: art prompts.
