# Body Reaction Benchmark trials

Roadmap step 5, GameSpeed side. Branch `feat/body-reaction-trials`, on top of
`feat/movement-engine-hardening` (#14).

## What the player sees

1. Start screen: Reaction Benchmark with Body chosen in the body control
   panel (adults only: the age step must say 18 or over; under-18 and unset
   ages stay on touch). The touch Reaction Benchmark is unchanged.
2. With the trials switch on, the body intro offers **Simple** (move any way
   on the cue) or **Choice** (step left, step right or jump, as shown), with
   the usual safe-space and framing steps and a camera-estimate note.
3. Camera on, still reading, then eight rounds. Each round: stand still in the
   middle, a random wait of 1.5 to 4 s, then a full-screen cue in very large
   type (GO, ← LEFT, RIGHT →, ↑ JUMP) readable from 2 to 3 metres.
4. Cue style comes from the existing sound training setting: Visual, Sound +
   visual, or Sound only. Simple trials play the go sound; choice trials play
   the existing direction tones. Sound only shows no picture.
5. Each round shows its outcome (time, too early, wrong way, missed, unclear
   move, lost you, camera paused). "Take the still reading again" and Exit are
   on screen. Leaving the screen or locking the phone turns the camera off and
   saves nothing, as in every GameSpeed body mode.
6. The end screen adds a "Camera-estimated response time" card: valid and
   invalid rounds, median, best valid, consistency, false starts, direction
   accuracy (choice), tracking interruptions, and the measurement source.
7. Stats screen: a "Body Reaction Benchmark (beta)" section with the best
   median and best single time for each trial kind and cue style, and body
   rounds marked "Body" in session history.

## Storage and separation

- No schema change. The round's existing `meta` JSON field (already synced to
  Supabase as `meta`) carries `inputMethod: "body"` and a `bodyTrial` record
  (version, kind, counts, best, consistency). Older rounds without
  `inputMethod` are touch, as before.
- Body trial rounds have no `benchmarkScore`: the touch composite score is not
  used for camera estimates. The median is only stored with 3 or more valid
  rounds.
- Touch personal bests, the friend leaderboard shell, the latest benchmark on
  the start screen, the stats summary and sport trends leave body rounds out.
- Body bests are grouped by trial kind and cue style. Body Reaction Benchmark
  rounds from before these trials (any move was a hit, timed differently) are
  their own "Earlier body rounds" group. Percentile estimates compare a round
  only with its own group.

## Switches

| Switch | Default | Gates |
| --- | --- | --- |
| `VITE_ENABLE_BODY_REACTION_TRIALS` | off | the simple and choice trials for a body Reaction Benchmark. Needs `VITE_ENABLE_BODY_MODES` too. When off, a body Reaction Benchmark plays as before |

Rules for this app: window 1,800 ms (the window the earlier body benchmark
gave each target), floor 180 ms, minimum confidence 0.5, camera gap limit
250 ms, 8 rounds.

## How a body response time is measured (reaction-trial-v1)

The same timing judge runs in Vanta and GameSpeed. It is
`reaction-trial.ts` (judge) and `reaction-session.ts` (round flow), copied
into both repos (only an import path differs) with the same fixture file
(`reaction-trial-v1.json`), so a rule change has to be made in both apps.

**Clock.** One monotonic clock: `performance.now()` and the timestamps that
`requestAnimationFrame` passes in. `Date.now()` is never used for a body time,
because it can jump when the phone's clock is corrected.

**When the cue is presented.** The cue time is the timestamp of the first
animation frame that draws the cue on screen. The app sets the cue in its
state, waits for the next animation frame, and records that frame's timestamp.
It does not use the moment the code decided to show the cue. If a sound plays
with the cue, it starts on that same frame, but the time still comes from the
picture: phone speakers start late by an amount that differs between phones,
and nothing is added or taken away for it.

**When movement is detected.** The response time is the movement engine's
`startedAtMs` for the move, minus the cue time. `startedAtMs` is the camera
frame where the body first left the still position, not the later frame
where the engine became sure. So the time does not grow with the engine's
confirmation delay. The camera's own delay (light to frame, usually tens of
milliseconds) is still inside the number. It is never subtracted, because it
is not known for a given phone.

**Frames taken before the cue.** Each camera frame carries the video's own
media time. The judge stores the newest media time it has seen when the cue is
drawn. A move whose start frame has a media time at or before that is a false
start (`stale_frame`), even if it is processed after the cue. A frame captured
before the cue can never make a valid response.

**Invalid frames.** A move with confidence under the minimum (0.5) is
`low_confidence` and counts as invalid, not as a miss. The first outcome in a
round is final: later moves, repeats and corrections in the same round are
ignored.

**Tracking interruptions.** If the body is lost after the cue, the round is
`tracking_lost`. If camera reads stop for longer than the gap limit after the
cue, the round is `frame_gap`, including when no read comes at all. If the app
is paused or hidden after the cue, the round is `interrupted`. All three are
invalid and are counted as tracking interruptions. If the body is lost before
the cue, the round restarts and nothing is recorded.

**Moving too early.** A move during the wait is a false start (`before_cue`).
A lean still held when the cue is drawn is a false start (`moving_at_cue`). A
move that starts after the cue but faster than the floor (180 ms) is `early`
and counts as a false start. The floor is a game rule to catch guesses, set
from common sports-timing practice; it is not a claim about how fast a person
can respond.

**Frame rate.** A slower camera does not change the rules. It makes times
coarser: at 30 frames a second a move can only start on a frame about every
33 ms, so a result is accurate to about one frame. A slow camera that skips
longer than the gap limit makes rounds invalid instead of slower. The frame
rate is not used to adjust or scale any time.

**What the number is.** A camera-estimated response time: from the cue frame
on screen to the first camera frame of the body's move, as this phone saw it.
It is not a laboratory reaction time and not a measure of processing speed.

**Summary.** Median and best come from valid rounds only, and need at least 3
valid rounds. Consistency is the mean distance of valid times from their
median (also 3 or more). Direction accuracy is only shown for choice trials.

**Kept apart.** Touch and body results are never compared or pooled. Simple
and choice trials, visual, sound-only and combined cues, and different move
sets each have their own records and personal bests.

For sound-only cues there is no picture, so the cue time is the animation
frame on which the sound is started. The speaker's own start delay is inside
the time and is not subtracted.

## Files

- `src/input/reactionTrial.ts`, `src/input/reactionSession.ts`: the timing judge
  and round flow (shared with Vanta).
- `src/input/bodyReactionTrials.ts`: rounds, rules, result, stored record,
  groups.
- `src/components/BodyReactionTrials.tsx`: the trial screen.
- `src/components/BodySwipeSession.tsx`: camera loop; forwards every frame to
  the trial screen when trials are on.
- `src/components/BodyTrialResultCard.tsx`, `EndScreen.tsx`, `StatsScreen.tsx`.
- Tests: `reactionTrial.test.ts`, `reactionSession.test.ts`,
  `bodyReactionTrials.test.ts`, `bodyReactionTrials.integration.test.tsx`,
  `bodyReactionTrialsSession.test.tsx`.

## Not shown by the tests

All tests use made-up frames. They do not show how real phones, light,
clothing, distance or speakers behave, or how close the camera estimate is to
a real response time. That needs the phone checks in `release-gates.md`.
