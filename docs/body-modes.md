# Body modes (camera control, beta)

Three modes can be played with the body instead of a finger. They come from the Movement lab
prototype tested on Dec 26 and use the same reader as Vanta's live movement games.

- **Body Swipe Strike:** lean or step left and right, jump for up, squat for down. The move must match the arrow.
- **Body Reaction Benchmark:** stand still, then move (step, jump or squat) the moment the target shows. A move with no target showing is a false start. Each target stays up 1.8 s (1.2 s by touch).
- **Scan check** (Peripheral Pulse with the camera): eyes on the middle, lean or step toward each side target, jump for a middle one. A lean toward a side with nothing there is a miss. Each pulse stays up 2.6 s.

## Switch

`VITE_ENABLE_BODY_MODES=true` (Vite env, read at build time). Off by default. Turn it on for
Preview first.

## Who can use it

The start screen's Camera control shows Touch and Body, plus an age group question.
Body is open only to players who pick "18 or over", the same adults-only beta rule as Vanta.
The age group is self-reported and kept on this device (`gamespeed:body-control:v1`).
A profile-level age step, and guardian consent for 13 to 17, would need a database change.

## Privacy and safety

- Nothing is recorded or uploaded. Each camera frame is read for shoulder and hip points and dropped.
- A "Camera on" badge shows while the camera runs, with a small mirrored preview so the player can frame themselves.
- The camera turns off when the round ends, the player goes back to the menu, or the screen is hidden. A round cut short this way is not saved.
- The setup screen asks the player to clear a safe space and stand 2 to 3 metres back.
- The round waits while the player is out of view.

## How it plays

- A still reading (about one second) comes first, then a 3 second countdown, then the normal round.
- Body moves go through the same hit and miss paths as finger swipes (`handleTargetClick`, `handleSwipeAttemptFail`, `handleBodyMiss`); `src/input/bodyModes.ts` decides what each move means in each mode, so scoring, streaks, sounds and stats keep working.
- In Swipe Strike each cue lasts about 1.6 s, easing to 1.1 s over the round. The timing window opens a little later than for a finger and stays open to the end of the cue.
- Finger taps and swipes do nothing in a body round, so the two kinds of score don't mix.
- Body rounds save with `meta.inputMethod = "body"` (synced to `user_rounds` with no database change) and keep their own personal bests.
- In local development only, arrow keys stand in for body moves.

## Files

- `src/input/bodyInput.ts`: body reader (copy of Vanta's `src/lib/capture/live-movement.ts`) and the gesture detector. Keep the two readers in step.
- `src/input/poseLandmarker.ts`: MediaPipe pose tracker, loaded from `/mediapipe/`.
- `scripts/sync-mediapipe-assets.mjs`: stages the tracker's WASM files and the lite pose model under `public/mediapipe/` before each build (`prebuild`).
- `src/input/bodyModes.ts`: which modes take body play, cue times, and what each move does.
- `src/components/BodySwipeSession.tsx`: camera, still reading and the round (all three modes).
- `src/components/BodyControlPanel.tsx`: Touch or Body choice and the age step.
- `src/utils/ageGate.ts`: age rule and saved choice.
