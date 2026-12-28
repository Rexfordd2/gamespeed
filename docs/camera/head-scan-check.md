# Scan Check by head turn (experimental)

Branch: `feat/head-scan-check`, on top of `feat/body-reaction-trials`.
Switch: `VITE_ENABLE_HEAD_SCAN_CHECK` (off by default; needs `VITE_ENABLE_BODY_MODES` too).
Status on 2026-12-28: code and synthetic tests only. Not checked on a preview, not
checked on a phone, not in production. Treat it as an experimental prototype.

## What it is

Estimated head-orientation response training, played as a camera version of
Peripheral Pulse (Owl Vision). After a random wait an arrow shows on the left or
right of the screen (and, if chosen, a tone from that side). The athlete turns
their head toward it while keeping the shoulders and feet still, then faces the
phone again before the next cue.

What it does **not** measure: eye gaze, peripheral vision, visual attention or
thinking speed. Every time is a camera estimate from the cue on screen to the
first camera frame of the turn, camera delay included. No result is a medical,
clinical or diagnostic finding, and the summary has no score, rating or
comparison with anyone.

## Feasibility: can the existing tracker tell left from right?

The body tracker (MediaPipe pose, lite model, one person, 640x480) already
returns the nose (0), the eyes (1 to 6), the ears (7, 8) and the shoulders (11,
12) on every frame. No face tracker, face recognition or identity matching is
added.

**The signal.** As the head turns, the nose moves sideways against the ears
(and, less, against the eyes), while the shoulders stay put. The reader
measures the nose's sideways offset from the middle of the ears, compared with a
still reading, as a share of the ear-to-ear width. With a typical head that
offset is roughly 0.65 x sin(turn angle).

**Why it is not yet trusted.** At 2 metres the whole head is only about 30 to 40
pixels wide in a 640x480 frame. The pose model's face points are coarse, and the
far ear fades from view on a turn. Whether the points are steady enough to
separate a 15 to 25 degree turn from noise, on real phones in real light, is not
known. Nothing in this branch proves it; the synthetic tests use a made-up head
model that is cleaner than a real camera. Until phone tests (below) pass, the
feature stays switched off and labelled experimental, and its numbers are not
saved anywhere.

**Preview-only readout.** On a local dev build or a preview deployment, adding
`?movementDiagnostics=1` to the address shows a small panel during Scan Check
with the live turn value, shoulder narrowing, sideways shift, distance change,
confidence, which points are used and the class. Use it on the phone test to
see whether the turn value stays near 0 when still and clearly passes the
threshold on a comfortable turn. Nothing in it is stored or sent.

## How a frame is read (`src/input/headOrientation.ts`)

1. Needs the nose and both shoulders (visibility at least 0.5) and either both
   ears or both eye corners (at least 0.35 each). Otherwise the frame is
   `unstable`.
2. x is flipped for the front camera (`mirrored`, as the movement engine does),
   so a turn to the player's right is positive.
3. A still reading of 10 steady reads is taken at the start, after a pause and
   on "Take the still reading again".
4. Each read is sorted into one class, in this order:
   - `body_moved`: the shoulder midpoint slid more than 0.35 of the shoulder
     width, the head-to-shoulder height changed by more than 20% (stepping
     nearer or further), or the movement engine sees a lean, jump or squat
   - `torso_rotation`: the shoulders look more than 14% narrower than in the
     still reading, after allowing for distance (the head usually turns with
     them, so this comes before the head check)
   - `head_left` / `head_right`: the turn value passed the threshold
   - `neutral`: within 0.08 of the still reading
   - `between`: neither
5. A class must hold for 2 reads in a row to count. The turn's start time is the
   first read that left the middle on that side. After one turn, the next counts
   only once the head is back in the middle.
6. If the ears fade (the far ear on a turn), the eyes take over, scaled by an
   anatomical estimate (`eyeYawGain` 2.5).
7. Head points unreadable for more than 200 ms count as lost tracking.

Thresholds (game rules, not physiological limits; all need phone tuning):

| Setting | Turn value | Rough angle |
| --- | --- | --- |
| Bigger turn (low) | 0.26 | about 24 degrees |
| Medium (default) | 0.20 | about 18 degrees |
| Smaller turn (high) | 0.15 | about 13 degrees |

None asks for more than a comfortable turn. The intro says so and asks the
athlete never to force the neck.

## Round flow and timing (`src/input/headScanCheck.ts`)

Reuses the shared round flow (`reactionSession.ts`, choice trials) and the shared
timing judge (`reaction-trial-v1`) unchanged, with the body trial rules: 1.8 s
window, 180 ms floor, 0.5 confidence, 250 ms frame gap, 1.2 s result hold,
1.5 to 4 s random wait. No new timing thresholds.

- Ready only when the movement engine is ready and the head has a still reading
  and is tracked.
- Neutral (needed to start each wait) only when the head is in the middle and
  the body is still: this is the return to neutral between trials.
- A torso turn or body move goes to the judge as a move with no confidence:
  before the cue it is a false start, after it the round is marked "Shoulders
  turned" or "Body moved". It never counts as a correct response.
- Losing the head before the cue restarts that round's wait; after the cue it is
  a tracking interruption and the round is not timed.
- Pause after the cue records the round as stopped. Resume takes a new still
  reading.

Options: visual only, sound and visual, or sound only (the existing panned
left and right tones); turn needed (low, medium, high); three practice cues
first (on by default, not counted); harder as it goes (arrows get smaller and
sit nearer the screen edge over the round; timing rules do not change). Cue
timing is always random; no fixed-timing option is offered, because a
predictable cue invites guessing.

## Results

Shown once at the end and not saved: correct responses, direction errors, median
response time (needs 3 correct), left and right cues with correct counts and
medians, turns toward each side, false starts, missed cues, tracking
interruptions, unclear turns, shoulder turns and body moves. Practice rounds are
left out. No result goes to history, stats, Supabase or any other service.

## Privacy and safety

- Camera only (`audio: false`); the microphone is never asked for.
- Pose points (face points included) are read from each frame in memory and
  dropped. They are passed from the camera loop to the head reader for that one
  frame and never stored, logged or sent.
- Adults only: the existing device age step (`18plus`) is needed for body
  control, and the app checks it again before switching Scan Check on.
- Pause and Exit are always on screen. Leaving the screen, locking the phone, or
  the end of the round turns the camera off.

## Tests (synthetic only)

`src/tests/headOrientation.test.ts`, `src/tests/headScanCheck.test.ts`,
`src/tests/headScanSession.test.tsx` and two cases in
`src/tests/bodySwipe.integration.test.tsx`. Frames come from a made-up head
model (`src/tests/fixtures/headPose.ts`). They cover: neutral and small wobble,
correct left and right turns, sensitivity, one-frame spikes, mirrored and
flipped camera frames, shoulder-only and shoulder-plus-head turns, sideways
steps and distance changes, a covered nose, weak points, hidden ears (eyes take
over), missing shoulders, tracking interruptions, return to neutral, head
shakes, practice rounds, pause, the summary, sound cues, the switch, and the
existing Peripheral Pulse body Scan check staying as it was with the switch
off. Passing them says the rules behave as written. It says nothing about real
accuracy.

## What stays unverified until phone tests

- Whether the turn value is steady when still and clearly passes the threshold
  on a comfortable turn, at 1.5 to 2.5 m, on iPhone Safari and Android Chrome.
- Whether glasses, hair over the ears, hats, beards, low light or backlight
  break the ear and eye points.
- Whether a head turn alone stays under the shoulder-narrowing limit for most
  people, and whether a real torso turn passes it.
- Whether the eye fallback scale (2.5) is anywhere near right.
- Whether the 2-read confirm adds too much delay at the phone's frame rate.
- Whether the panned tones are clear enough from the phone speaker to tell left
  from right.
- That the camera light goes off on exit, lock and the end of the round.

Phone-test rows are in [release-gates.md](release-gates.md). If the phone tests
show the head points are not reliable, keep the switch off, write down what
failed here, and leave the prototype in place rather than presenting weak
readings as measurements.
