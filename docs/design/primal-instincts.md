# Primal instincts: Gamespeed's look and motion

Gamespeed trains reaction, vision, awareness and decision speed. The brand idea is that every drill wakes an animal instinct (Panther, Cobra, Jaguar, Anaconda, Capuchin, Owl, Crocodile). The look should feel like a predator at night: dark, warm, watchful, and fast when it strikes.

## Palette

| Token | Value | Use |
|---|---|---|
| `--gs-near-black` | `#050302` | Deepest background |
| `--gs-deep-jungle` | `#0C0705` | Page background, theme color |
| `--gs-dark-canopy` | `#1A0E08` | Raised panels |
| `--gs-ember` | `#FF5B1F` | Heat: CTAs, streak, danger of missing |
| `--gs-fang` | `#FFB13B` | Predator gold: targets, primary accent, rank |
| `--gs-blood` | `#E23A2E` | Misses and warnings only |
| `--gs-bone` | `#F2E8D5` | Body text |
| green (existing) | unchanged | Hits and success, so feedback reads the same as before |

Targets use predator gold (`jungleTheme.targetColor`) so they pop against the warm dark. Keep semantic colors for feedback: green means a hit, red means a miss.

## Type

Barlow Condensed in black italic for titles and big numbers (`.primal-title`, gradient text from bone to fang to ember). Eyebrows are small, wide-tracked caps (`.primal-eyebrow`). Body text stays in the existing sans.

## Motifs

- **Predator eyes** (`PredatorEyes`): two glowing eyes that blink and glance. In the backdrop and the hero. They turn red after a miss.
- **Claw marks** (`.primal-claws`, `.primal-claw-rake`): three slashes on panels; a rake sweeps the backdrop on strong moments.
- **Embers** (`.primal-ember`): sparks rising from the bottom. 12 on desktop, 6 on phones, none with Save-Data or reduced motion.
- **Firelight**: a slow breathing warm glow behind everything.
- **Sigils** (`PrimalSigil`): each instinct's icon inside a slowly turning ring, used for today's instinct and on results.
- **Hunt streak**: seven claw marks, one lit per day in the streak, with a heartbeat on the count.

## Motion rules

1. Animate only `transform` and `opacity` so phones stay smooth. No layout animation.
2. Ambient motion is slow (5 to 12 seconds). Feedback motion is fast (under 250 ms).
3. Decor never sits on top of a target and never takes taps (`pointer-events: none`).
4. `prefers-reduced-motion: reduce` stops every animation here and hides embers and the claw rake.
5. Low stimulation (cue intensity low) drops the embers and the third pair of eyes.
6. The night guardrail replaces the "hunt now" push with a calm note.

## Home for returning players

Returning players land on the **Hunt hub** (`src/components/primal/HuntHub.tsx`), taking the same approach as Athlete Houze's Today feed: one clear next play first.

- Today's instinct: the weakest tracked instinct from `getTodaysInstinct`, with a one-tap **Hunt now**. With fewer than two tracked instincts it falls back to Cobra Strike (Quick Tap).
- Hunt streak, last score, best mark, weekly pack challenge, and rank (TRAIL, CANOPY, HUNT, PREDATOR, APEX from `getInstinctTierFromUnlocks`). Every number comes from the existing progression helpers.
- More ways to train: Runway, Sport Vision (only when its switch is on), Coach, My marks.

First-time players still see the original intro and onboarding first.

## What didn't change

- No build-time switch changed (`src/config/featureFlags.ts`).
- Camera play stays adults only; microphone access and frame uploads stay off.
- No new dependencies.

## Skills

Use the skills in `.claude/skills/` for further design work, with this guide as the source of truth for this app's look.
