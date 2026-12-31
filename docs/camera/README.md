# Camera integration status (GameSpeed)

Last checked: 2026-12-28. Read this first before working on body control.
Related: [movement engine v2](movement-contract-v2.md), [movement contract v1](movement-contract-v1.md),
[decisions](decisions.md), [release gates and device tests](release-gates.md),
[body modes](../body-modes.md). Vanta keeps the same set of documents in
`docs/camera/`.

## How to read the status columns

Each level is separate. A later level is never claimed from an earlier one.

1. **Code**: the code is on the branch named.
2. **Tests**: the full checks passed (`npm run typecheck`, `npm run lint`,
   `npm run test`, `npm run build`).
3. **Preview built**: Vercel reported a successful preview build for that commit.
   This does not say whether the body modes switch is on there.
4. **Preview checked**: someone opened the preview with the switch on and played.
5. **Phone checked**: played on a real phone (iPhone Safari and Android Chrome).
   Browser emulation does not count.
6. **Production**: on `master`, released, and checked live.

## Status

| Work | Branch (commit) | Code | Tests | Preview built | Preview checked | Phone checked | Production |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sound cues and crowd noise (touch play, no camera) | `feat/sound-cues` (0f2ce05) | yes | yes, 171 tests | yes | no | no | no |
| Body Swipe Strike and the age step | `feat/body-swipe-strike` (e8a6648) | yes | yes, 200 tests | yes | no | no | no |
| Body Reaction Benchmark and Scan check | `feat/body-reaction-benchmark` (68bfd7e) | yes | yes, 212 tests | yes | no | no | no |
| Movement contract v1, closest-person pick, camera policy header, these docs | `feat/movement-contract-v1` (c2b42dd) | yes | yes, 229 tests | yes | no | no | no |
| Movement engine v2: body session lifecycle fixes, tracker retry, local diagnostics | `feat/movement-engine-hardening` (03d536c) | yes | yes, 272 tests | yes | no | no | no |
| Body Reaction Benchmark trials, shared timing judge ([body-reaction-trials.md](body-reaction-trials.md)) | `feat/body-reaction-trials` | yes | yes, 360 tests | after push | no | no | no |
| Scan Check by head turn in Peripheral Pulse, experimental ([head-scan-check.md](head-scan-check.md)) | `feat/head-scan-check` | yes | yes, 425 tests | after push | no | no | no |
| Voice commands (roadmap step 7): shared voice interface, fake adapter, tap alternatives, Call It judge, voice lab; microphone off ([voice-commands.md](voice-commands.md)) | `feat/voice-commands` | yes, live microphone disabled | yes, 530 tests, synthetic commands only | after push | no | no | no |
| Ranked camera competition design: taxonomy, pool key, validator, draft server-written table (not applied) ([../scoring/ranked-camera-competition.md](../scoring/ranked-camera-competition.md)) | `feat/ranked-scoring-design` | design code only, imported by nothing | yes, 545 tests, synthetic data only | after push | no | no | no |

## Branch map

```
master (fe1ad7f)
└── feat/sound-cues (0f2ce05)                  sound cues, crowd noise
    └── feat/body-swipe-strike (e8a6648)       age step, body reader, Swipe Strike
        └── feat/body-reaction-benchmark (68bfd7e)   Reaction Benchmark, Scan check
            └── feat/movement-contract-v1      contract v1, fixtures, header, docs
                └── feat/movement-engine-hardening   engine v2, lifecycle, diagnostics
                    └── feat/body-reaction-trials   simple and choice body trials, timing judge
                        └── feat/head-scan-check   Scan Check by head turn (experimental)
                            └── feat/diagnostics-report   Copy report on the diagnostics panel
                                └── feat/voice-commands   voice interface, Call It, voice lab (mic off)
                                    └── feat/ranked-scoring-design   ranked design, draft table (not applied)
```

Each branch holds the one before it. Merge in this order. CI
(`.github/workflows/deploy.yml`) runs only on pushes and pull requests to
`master`, and a push to `master` also releases to GitHub Pages. Only the bottom
pull request of the stack gets CI. Run `npm run verify` locally on each branch.

Other open pull requests: #9 and #2 (ready for review), #8, #7, #6, #5 and #1
(drafts). Check them for edits to `Game.tsx` before merging the body branches.

## Switch inventory

Build-time Vite values. Changing one needs a new build.

| Switch | Default | Gates |
| --- | --- | --- |
| `VITE_ENABLE_BODY_MODES` | off | every body (camera) mode. On only when the value is exactly `true` (any case, spaces trimmed). Unlike Vanta, `1` does not turn it on |
| `VITE_ENABLE_BODY_REACTION_TRIALS` | off (added on `feat/body-reaction-trials`) | simple and choice trials for a body Reaction Benchmark; needs body modes too |
| `VITE_ENABLE_HEAD_SCAN_CHECK` | off (added on `feat/head-scan-check`) | experimental Scan Check by head turn for a body Peripheral Pulse; needs body modes too. Keep off in production until it passes phone tests |
| `VITE_ENABLE_VOICE_LAB` | off (added on `feat/voice-commands`) | the preview voice lab at `?view=voice-lab`, adults only; fake adapter, never the microphone |
| `VITE_ENABLE_VOICE_COMMANDS` | off (added on `feat/voice-commands`) | reserved for live voice; does nothing while `LIVE_MICROPHONE_APPROVED` is false |
| `VITE_ENABLE_SPORT_VISION` | off (added on `feat/sport-vision-lab`) | Sport Vision eye warm-ups at `?view=sport-vision` and a home screen button. Camera play in it also needs body modes and the 18+ age group. See `docs/sport-vision/README.md` |
| `VITE_LANDING_EXPERIMENT_VARIANT` | unset | landing page test, not camera |
| `VITE_APP_ENV` | unset | environment label, not camera |

## Where the camera rules live

- **Camera and microphone policy:** before `feat/movement-contract-v1`, GameSpeed
  sent no Permissions-Policy header, so the browser default applied (camera and
  microphone allowed for the site when asked). The branch adds
  `Permissions-Policy: camera=(self), microphone=(), geolocation=()` in
  `vercel.json` for Vercel. GitHub Pages can't send custom headers, so the Pages
  copy still relies on the app never asking for the microphone. The camera is
  asked for with `audio: false` in `src/components/BodySwipeSession.tsx`.
- **Adults only:** `src/utils/ageGate.ts`. The player picks an age group on the
  device (`localStorage` key `gamespeed:body-control:v1`). Body play opens only
  for `18plus`, only for body modes, and only with the switch on.
- **Scores:** body rounds use the same scoring as touch and sync to
  `user_rounds` with `meta.inputMethod = 'body'`. Body personal bests are kept
  apart from touch bests (`src/utils/sessionStats.ts`). No landmark or frame is
  in the saved round.
- **Camera life:** `BodySwipeSession.tsx` stops the camera when the round ends,
  the screen is hidden, the page is left and the screen closes, and closes the
  tracker.

## What contract v1 changed in body play

- The move rules are the same as before (squat held 200 ms, 250 ms between
  moves) but now live in `src/input/movementContract.ts`, shared word for word
  with Vanta through the fixture file.
- A moment out of view no longer leaves an old lean behind, so coming back into
  view can't fire an extra move.
- With more than one person in view, the closest one is the player.
- `vercel.json` sends `Permissions-Policy: camera=(self), microphone=(), geolocation=()`,
  checked by `src/tests/cameraPolicy.test.ts`.
- Body moves are still scored when confirmed, not from their start. That is the
  next queue item.

## Known blockers

| Blocker | Why it matters | Who can clear it |
| --- | --- | --- |
| Age group is self-reported on the device | Anyone can pick 18 or over. A profile-level age step needs a database change | Guy |
| No phone test of body play | Only automated tests so far | Guy, on a preview with `VITE_ENABLE_BODY_MODES=true` for Preview |
| No phone test of Sport Vision | Only automated tests so far | Guy, on a preview with `VITE_ENABLE_SPORT_VISION=true` (and body modes for camera play) |
| Preview switch unknown | The Vercel environment can't be read from here | Guy |
| Down moves score 200 ms late | GameSpeed scores a body move when it is confirmed, so a squat (held 200 ms) is slower than a lean. Body bests are kept apart, but within body play the down cue is harder | Next build step |
| Live voice not approved | Guy picked sound level only on 12-28. Shout on Cue is built on fake levels in the voice lab; the microphone stays off until he reviews it and approves the header change and LIVE_MICROPHONE_APPROVED in writing (voice-commands.md, last section). | Guy |

## Remaining queue, in order

1. Movement contract v1 with shared fixtures, and the camera policy header
   (this branch).
2. Draft pull requests for the passing branches, bottom first.
3. Guy's phone test of the body modes on a preview.
4. Merge in branch order after review; then the switch on for Preview, then
   Production.
5. Time body moves from their start (contract `atMs`) so down cues aren't slower.
6. A slow-phone guard for body play.
7. A profile-level age step (needs Guy's yes and a database change).
8. Voice commands: built with the microphone off (draft pull request). Live
   voice only after Guy's written decision in voice-commands.md section 10.
9. Ranked play: design ready for review (docs/scoring/). GameSpeed rounds are
   written by the browser, so nothing here can be ranked until a server path
   exists and is approved. Body drills stay practice.
10. Shout on Cue (sound level only): built on fake levels on branch
    feat/loudness-drill; microphone off. Next is Guy's review in the voice lab.
