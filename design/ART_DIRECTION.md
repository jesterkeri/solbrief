# Sol Brief: art direction (draft, 11 Dec 2026)

Refs Joshua picked: Prism (3D coins on a dark app, purple pill buttons) and a dark music app (soft aurora glow, one pastel featured card per screen, rich thumbnails). Goal: premium, with colour pop, carried by art rather than UI decoration.

## The look in one line
Two voices, balanced (Joshua, 11 Dec): **soft 3D art for the one hero moment per screen**, and **Slush-style 3D stickers for the small icons**, sitting on Material 3 expressive shapes. Material 3 sets the structure, shapes and type (Google Sans Flex); it does NOT supply the icons (Joshua, 11 Dec). All art comes from ChatGPT.

## Rules
- **Objects, not scenes.** One object per image, centred, floating, slight 3/4 angle, a soft contact shadow under it. No rooms, no backgrounds, no people.
- **Material:** soft matte plastic with a satin sheen, rounded edges everywhere (no sharp corners), gentle subsurface glow on the lit edge. Never chrome, never glass, never glitter.
- **Light:** one key light top left, a soft rim light from behind in the object's own colour. Shadows go deep violet, never grey or black.
- **Colour:** each object is one pop colour from this set, with Solana purple as the anchor:
  - Solana purple #9945FF (with lilac #C4A6FF highlights)
  - Coral #FF7A59
  - Lime #C6F36B
  - Sky #7CC4FF
  - Butter #FFD66B
- **Background:** fully transparent PNG. If ChatGPT can't do transparency, plain flat #0F0D13 (the app's dark), no gradient, no vignette.
- **Never:** text, letters, numbers, logos (no Solana logo, no token logos, no Superteam logo), crypto symbols, faces, hands, UI screens, sparkles, stars in the background, lens flare.
- **Size:** 1024 x 1024, object filling about 70% of the frame, same scale and angle across the set.

## Asset list (onboarding)

| File | Where it goes | Object | Pop colour | Status |
|---|---|---|---|---|
| `art/how.png` | How it works, featured card | a rounded bell with a small glowing orb beside it | Solana purple | DONE (11 Dec) |
| `art/notify.png` | Allow notifications, featured card | the same bell, tilted as if ringing, with two soft rings | Solana purple | using how.png until made |
| `art/superteam.png` | Superteam featured card | a rounded briefcase | Butter | needed |

Small icons are **Slush-style 3D stickers** (Joshua, 11 Dec: the creative icons of the Growth Up and Slush references, not Material icons and not pencil drawings). Each sits on a Material 3 expressive shape in its pop colour, slightly overlapping the shape's edge.

| File | Where it goes | Sticker | Pop colour |
|---|---|---|---|
| `art/s-watch.png` | How it works, step 1 | a round eyeball character, big friendly eye | lilac #C4A6FF |
| `art/s-notify.png` | How it works, step 2 | a small bell with a happy face, mid-ring | lime #C6F36B |
| `art/s-why.png` | How it works, step 3 | a speech bubble with a smiling face | coral #FF7A59 |
| `art/s-tokens.png` | "Tokens I hold" row | a coin with a smiley face (like Slush's smiley coin), blank otherwise | butter #FFD66B |
| `art/s-creator.png` | "Creator work" row | a chunky video camera with a face on its side | coral #FF7A59 |
| `art/s-dev.png` | "Developer updates" row | a little laptop with a smiling screen | sky #7CC4FF |
| `art/s-superteam.png` | Superteam card | a rounded briefcase with a face | butter #FFD66B |

## Sticker prompts (a NEW ChatGPT chat)

**1. Set the style (paste first):**

> I'm making a set of small 3D sticker icons for a premium dark mobile app, in the playful style of the Slush wallet website: chunky, rounded, toy-like 3D objects with simple friendly faces (two dot eyes and a small smile), soft matte material with a slight satin sheen, gentle studio lighting from the top left, bold saturated colour. Every image: one object only, centred, slight 3/4 angle, filling about 75% of a 1024x1024 square, transparent background, a very soft contact shadow under it. No text, letters, numbers, logos or crypto symbols, no background elements, no sparkles. Same scale, angle, lighting and face style across the whole set. Reply "ready" and wait.

**2. Then one message per sticker:**

> A round eyeball character with one big friendly eye, lilac #C4A6FF.

> A small bell with a happy face, tilted as if ringing, lime #C6F36B.

> A speech bubble with a smiling face, coral #FF7A59.

> A coin with a smiley face on it, blank otherwise, butter yellow #FFD66B.

> A chunky video camera with a face on its side, coral #FF7A59.

> A little laptop whose screen shows a smiling face, sky blue #7CC4FF.

> A rounded briefcase with a friendly face, butter yellow #FFD66B.

**If one is off-style**, reply in the same chat: "Match the style rules exactly: same toy-like 3D look, same face style, transparent background, nothing else."

Save into `design/sol-brief-canvas/preview/art/` with the file names above; each one drops into its shape automatically.

## Prompts (paste into ChatGPT, one chat, in this order)

**1. Set the style (paste first):**

> I'm making a set of 3D icons for a premium dark mobile app. Every image in this chat follows these rules: one object only, centred, floating at a slight 3/4 angle, filling about 70% of a 1024x1024 square. Soft matte plastic with a satin sheen and fully rounded edges. One key light from the top left and a soft rim light from behind in the object's own colour. A soft contact shadow under the object, tinted deep violet, never grey. Transparent background. No text, letters, numbers, logos, symbols, faces, hands, sparkles or background elements. Same scale, angle and lighting for every image. Reply "ready" and wait.

**2. Then one message per object:**

> A rounded briefcase in butter yellow #FFD66B.

> The same bell as before, tilted as if ringing, with two soft rings of light around it, Solana purple #9945FF.

**If one comes out off-style**, reply in the same chat: "Match the style rules exactly: same angle, same lighting, satin matte, transparent background, no extra elements."

Save each into `design/sol-brief-canvas/preview/art/` with the file names above and I place them.

## How the UI uses the art
- One featured card per screen in that screen's pop colour (lilac for How it works and notifications, butter for Superteam), with the art breaking out of the card's top edge.
- Interest rows get the art as their thumbnail on a tinted square in the same colour.
- Tokens keep real token logos from CoinGecko in the app (coin discs in the preview).
- Everything else stays quiet and dark, so the colour comes from the art and the one featured card.

## Connect screen hero (Slush-style, Joshua 11 Dec)

Connect now follows Slush's homepage: a giant condensed **SOL / BRIEF** wordmark, one big 3D object curling through and behind it, small stickers floating around (the bell, the smiley coin, the camera, the laptop), the tagline under it with the official Solana wordmark, and a pill button.

| File | What | Notes |
|---|---|---|
| `art/noodle.png` | the big 3D object behind the wordmark | portrait, 1080 x 1920, transparent background |

**Prompt (its own new ChatGPT chat):**

> A single giant, thick 3D tube shaped like a long soft noodle, looping and curling across a tall portrait frame (1080x1920), entering from the top right, making one big loop through the middle, and leaving off the bottom left, cropped by the edges of the frame. The material is soft matte with a fine bumpy texture like the surface of a stress ball, lit softly from the top left. Colour: Solana purple #9945FF, with lighter lilac #C4A6FF on the lit side and deep violet #3B0F8C in the shadows. Transparent background. No text, logos, symbols, faces, other objects or background elements.

If it comes out too busy, reply: "Simpler: one smooth loop, fewer turns, same texture and colours."

The stickers on Connect reuse the sticker set above (`how.png`, `s-tokens.png`, `s-creator.png`, `s-dev.png`).

## Brief page event art (11 Dec, after Pinterest)

Premium news and briefing apps lead with an image: full bleed, the headline laid over the bottom on a soft dark fade, the same art reused as the thumbnail in lists. Our images are 3D renders in the exact style of the approved notification bell (`art/notify.png`), one per event type.

Use one ChatGPT chat. Paste the style block first, then one line per image. Attach `art/notify.png` as the style reference.

**Style block (paste first):**

> Match the attached bell exactly: same soft glossy 3D render, satin finish, rounded friendly forms, soft studio light from the top left, gentle reflections, Solana purple #9945FF with lilac #C4A6FF highlights and deep violet #3B0F8C shadows. One object, centred slightly above the middle, with generous space around it. Background: a smooth deep plum gradient, #2A1650 at the top fading to #120B1E at the bottom, no texture. Square, 1536x1536. No text, numbers, logos, symbols, faces or extra objects.

Then one per message:

| File | Event | Prompt |
|---|---|---|
| `art/ev-liquidity.png` | liquidity pulled from a pool | > A shallow round glass pool of glossy purple liquid, with a stream of liquid pouring out of a notch in its rim and falling off the bottom. |
| `art/ev-price.png` | big price move | > A thick glossy purple coin standing on its edge, tilted, with a bold rounded arrow curving sharply upward behind it. |
| `art/ev-bounty.png` | bounty or project | > A rounded glossy purple briefcase, slightly open, with a soft glow coming from inside. |
| `art/ev-hackathon.png` | hackathon or grant | > A rounded glossy purple trophy cup with two soft handles. |
| `art/ev-sdk.png` | SDK release | > A rounded glossy purple laptop, open, its screen glowing softly lilac with no text or symbols. |
| `art/ev-quiet.png` | the quiet day | > The same bell as the reference, resting on its side, still, with a small crescent moon floating above it. |

If one drifts off style, reply: "Match the reference bell exactly: same material, light, colours and background gradient. One object only."

Save them into `design/sol-brief-canvas/preview/art/` with the file names above. The page picks them up by name; until a file exists the hero falls back to the 3D coin.
