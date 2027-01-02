# GameSpeed: quick start for short sessions

Read this first so a short session doesn't have to relearn the setup. Facts marked "as of" can go stale: check the live source before acting on them. This repo is public, so nothing secret goes in it.

Design skills live in `.claude/skills/` (see `.claude/skills/README.md`). The look and motion rules are in `docs/design/primal-instincts.md`: the repo's own rules and that guide come first.

## What this is
- Browser reaction and eye-training games (Quick Tap, Multi Target, Swipe Strike, Hold Track, Sequence Memory), plus camera body modes behind switches. Part of the Athlete Houze ecosystem: saved rounds can go to Athlete Houze after a consented pairing.
- Vite 5 + React 18 + Tailwind, MediaPipe in the browser, Supabase for sign-in and cloud save (`src/lib/supabase.ts`).
- Default branch is `master`, not main.

## Where it runs (as of Jan 1, 2027)
| What | Where |
|---|---|
| Vercel | Production from master (gamespeed.vercel.app); PRs get Preview deploys |
| GitHub Pages | rexfordd2.github.io/gamespeed, built by `.github/workflows/deploy.yml` on every push to master |
| Database | Supabase project "Gamespeed.v1" (built into `src/lib/supabase.ts` as the production default) |
| Live version | `938f38b` (PR #25) on both Vercel and Pages, Jan 1 |

## Run and test (Windows cmd)
```
npm ci
copy .env.example .env.local
npm run dev
npm run verify
```
`npm run verify` runs typecheck, lint (zero warnings), tests and a build. CI does the same on Node 20 before the Pages deploy.

## Switches (build time, all off unless set to "true")
Read in `src/config/featureFlags.ts`.
- `VITE_ENABLE_BODY_MODES` (camera control). `VITE_ENABLE_BODY_REACTION_TRIALS` and `VITE_ENABLE_HEAD_SCAN_CHECK` need it on too.
- `VITE_ENABLE_SPORT_VISION`, `VITE_ENABLE_VOICE_LAB`, `VITE_ENABLE_VOICE_COMMANDS`.
- The Pages workflow sets none of them, so all are off on Pages. Vercel values are only visible in Vercel.

## Guardrails
- Go ahead without asking: branches, tests, draft PRs.
- Stop for Guy's yes: merging (a merge to master deploys to Vercel and Pages), changing Vercel env vars, resuming or changing the Supabase project.
- Keep keys and tokens out of the repo, PRs and chat. Only the Supabase publishable key may appear in client code.

## Open items (as of Jan 1, 2027)
- The "Gamespeed.v1" Supabase project is paused (INACTIVE), so sign-in and cloud save likely fail on the live sites unless Vercel points at another project. Resuming it is Guy's call.
- `supabase/` holds loose SQL files, not a migrations folder, so there is no record of what the live schema should be.
- Open PR #9 removes placeholder proof and the fake leaderboard; not merged.
