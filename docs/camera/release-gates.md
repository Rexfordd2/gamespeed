# Release gates and device tests (GameSpeed body play)

A body mode moves to the next stage only when every gate for that stage is met.
Each gate is checked by a person and written down with the date.

## Gate 1: ready for a preview test

- [ ] The branch passes `npm run verify` (type check, lint, tests, build).
- [ ] The movement contract fixtures pass (`src/tests/movementContract.test.ts`).
- [ ] The Vercel preview for the commit built.
- [ ] The Preview environment has `VITE_ENABLE_BODY_MODES=true`, then the preview
      was rebuilt.

## Gate 2: phone test on the preview

| Check | iPhone Safari | Android Chrome | Laptop Chrome |
| --- | --- | --- | --- |
| The camera prompt asks for the camera only, never the microphone | | | |
| Picking under 13 or 13 to 17 keeps touch play, with no camera prompt | | | |
| Still reading finishes standing 6 to 8 feet back | | | |
| Swipe Strike: lean left and right, jump and squat each hit once | | | |
| Reaction Benchmark: any move hits; moving before the target is a miss | | | |
| Trials switch on: Simple and Choice show in the body intro | | | |
| Cues are readable from 2 to 3 metres | | | |
| Choice: step left, step right and jump each register as the cue's direction | | | |
| Moving during the wait, or leaning into the cue, shows Too early | | | |
| Stepping out of view after the cue shows Lost you; the round is not timed | | | |
| Sound + visual and Sound only play the cue sound with the cue | | | |
| End screen body card shows every count and the camera-estimated label | | | |
| Stats: body bests appear under Body Reaction Benchmark; touch bests unchanged | | | |
| Body times feel plausible next to a stopwatch video (no accuracy claim) | | | |
| Scan check: lean toward the side target; squat or jump for the middle | | | |
| A dip before a jump does not count as a squat | | | |
| Walking out of view pauses the round, with no extra move on return | | | |
| Locking the phone or switching apps turns the camera light off | | | |
| Ending the round turns the camera light off | | | |
| Body bests show apart from touch bests | | | |
| Sound cues play in time with targets (touch play) | | | |
| The phone stays smooth for a full round | | | |
| Head Scan Check switch on: Owl Vision body play opens the head-turn setup | | | |
| Head Scan Check: with `?movementDiagnostics=1`, the turn value stays near 0 standing still | | | |
| Head Scan Check: a comfortable turn each way registers as that side at medium | | | |
| Head Scan Check: turning the shoulders shows Shoulders turned, not a correct turn | | | |
| Head Scan Check: stepping sideways shows Body moved | | | |
| Head Scan Check: with glasses, a hat, and hair over the ears (note which fail) | | | |
| Head Scan Check: the left and right tones can be told apart from the phone speaker | | | |
| Head Scan Check: Pause, Resume and Exit work; Exit turns the camera light off | | | |
| Head Scan Check: the summary shows at the end and nothing appears in history | | | |
| Voice lab (lab switch on): opens for adults only; never shows a microphone prompt | | | |
| Voice lab: every command has a tap button; Stop and Cancel ask for a tap on Confirm | | | |
| Voice lab, Call It: tap answers score right or wrong; the summary says speech-estimated | | | |
| Live voice: not testable until Guy approves it (voice-commands.md section 10) | | | |

## Gate 3: merge

- [ ] Gate 2 passed on both phones.
- [ ] The pull requests are reviewed and merged in branch order.
- [ ] CI passed on `master` after each merge (a push to `master` also releases
      to GitHub Pages, so each merge is a release there).

## Gate 4: production

- [ ] Guy's yes to set `VITE_ENABLE_BODY_MODES=true` for Production, and a
      redeploy.
- [ ] One body round played on the production site on a phone.
- [ ] Before a public launch, a profile-level age step is in place or Guy has
      accepted the device-only age step in writing.
