# Sport Vision (beta)

Sport Vision is an eye warm-up built on the balls of each sport. Balls come at
the player in perspective: they start small and far away, grow as they close,
rise and drop, bend late, wobble, bounce, vanish mid-flight, or come two and
three at a time from different distances. The player answers with taps, or,
for adults with body modes on, with body moves read by the camera.

It is behind its own switch, `VITE_ENABLE_SPORT_VISION`, and is off unless the
value is `true`. With the switch off nothing changes in the app and
`?view=sport-vision` shows the home screen.

## Why it was built

A review of the 8 existing modes (Reaction Benchmark, Quick Tap, Multi Target,
Swipe Strike, Hold Track, Sequence Memory, Peripheral Pulse, Calm Focus)
found that:

- every target is an abstract round dot; the sport shows only in copy and
  accent colours;
- nothing moves in depth, so nothing trains time to contact, the read of a
  break, or anticipation from early flight;
- body play reuses the same four moves with no sport meaning.

Sport Vision keeps those modes as they are and adds sport ball flights.

## The drills

Each drill trains one skill that sports vision training works on. The skill
list follows a review of vision training for cricket (PMC10536906: saccades,
smooth pursuit, depth, peripheral vision, dynamic visual acuity, anticipation
through temporal occlusion, reaction time, visual memory) and a review of
peripheral vision tools (PubMed 34285176: Dynavision D2, Vienna Test System,
FitLight, NeuroTracker, Nike Vapor Strobe). The same review notes that
transfer from drills to play is inconsistent and samples are small, so these
are warm-ups, not eye tests, and the app makes no claim that they improve
vision.

| Drill | Skill | Touch | Camera |
| --- | --- | --- | --- |
| Incoming Read | Time to contact | Tap the ball as it fills the ring | Lean or step to its side as it arrives |
| Rise and Drop | Tracking a rising ball | Tap it as it drops into you | Jump for high, squat for low |
| Big Curve | Reading the break | Tap the side it finishes on, early | Lean to that side, early |
| Blackout | Anticipation (occlusion) | When it vanishes, tap where it will cross | Move to where it is going |
| Swing or Take | Go or no-go | Tap only if it finishes in the zone | Move only if it finishes in the zone |
| Spin Read | Detail on a moving ball | Pick the colour you saw | Touch only |
| First to Arrive | Depth and speed judgment | Tap the ball that gets to you first | Lean toward it |
| Ball Tracker | Tracking several things | Follow the glowing balls, then tap them | Touch only |

Each sport also has an eye warm-up circuit of 4 drills (5 balls each, 2 for
the tracker).

Levels: **Warm** (slower, contact ring shown), **Game speed** (ring still
shown), **Elite** (faster, no ring, the ball vanishes earlier and breaks
later). Every set gets a fresh random seed, and every ball has a random wait
before it leaves so the start can't be timed.

## Sport scenarios

| Sport | Ball | Examples |
| --- | --- | --- |
| Baseball / Softball | baseball, softball | fastball, changeup, windmill, slider, curveball, rise ball, knuckleball, strike zone |
| Soccer | soccer ball | driven cross, free kick bend, knuckle shot, dipping shot, shot through traffic, save it or leave it |
| Football | football | bullet on a slant, deep ball over the shoulder, punt, ball fading in the wind, catchable or overthrown |
| Volleyball | volleyball | serve receive, hard driven attack, set or dig, float serve, topspin dip, in or out |
| Basketball | basketball | chest pass, skip pass, rebound or bounce pass, pass through traffic, real pass or fake |
| Racquet | tennis ball, pickleball | return of serve, volley, pickleball drive, lob or drop shot, slice, kick serve, in or out |
| Boxing | glove | jab, straight right, uppercut or overhand, hook, real punch or feint, pad colours |

Exact scenario lists are in `src/vision/sportProfiles.ts`.

## How camera play works

Setup, in the words the player sees:

- Prop the phone up at about chest height in good light. Stand 2 to 3 metres (7 to 10 feet) back, with shoulders and hips in the picture.
- Stand in the middle and hold still while it reads your stance. Stepping nearer or farther makes it read the stance again, and play waits.
- Moves are a big lean or a full step left or right, a real jump and a deep squat. Small shifts are not read.
- After each move, come back to the middle. The camera reads the next move only from the middle.
- Move only after the ball leaves.

What the screen does to help:

- **Check your moves:** before a camera set, the camera picture shows large and a tile for each move the set uses lights up when the camera reads it. "Start the set" or "Skip and start".
- **Live chip:** at the top during play. Green "Camera sees you" with the stance read (middle, leaning left, jump), yellow while it reads the stance, red when the player needs to step back or into view.
- **Move read:** each move the camera reads shows for a moment at the bottom.
- **Why a move did not count:** "read before the ball left", "read, but too soon" (timing drills: the ball is still live, so the player can come back to the middle and move again), "wait until the ball vanishes" (Blackout), or "this ball takes lean left or lean right".
- **Clear results:** a wrong side says which move was read and which was needed; a ball with no move says "No move read in time".

The movement engine's thresholds are shared with the other camera modes and were not changed.

## Scoring

Rules are in `src/vision/session.ts` (`VISION_RULES`, version
`sport-vision-v1`). Each ball is worth up to 100 points and the set score is
the share of points. Timing tiers are 60 / 140 ms for taps and 120 / 250 ms
for camera moves, because a camera estimate is less exact than a tap. Camera
moves are timed from when the move began. Reads score more the earlier they
are right. Bests are kept on this device only, apart for touch and camera.

## Privacy and safety

- Nothing is recorded or uploaded. Results stay in this device's storage.
- Camera play needs body modes on (`VITE_ENABLE_BODY_MODES=true`) and the 18+
  age group. Under-18 players can't choose camera play.
- With the camera, each frame is read for body points and dropped. The camera
  turns off when the set ends, the player leaves, or the screen is hidden.
- No microphone, no new dependency, no database change, no cloud save.

"Recording their body reacting" is read as the camera reading the player's
reactions live. A saved replay is not built; an on-device replay could come
later and would need its own yes.

## Code

- `src/vision/flight.ts`: ball flight in 3D and the perspective projection.
- `src/vision/sportProfiles.ts`, `scenarios.ts`, `drills.ts`: sports, scenario
  builders and drill copy.
- `src/vision/session.ts`: the judge. It holds no timers; the screen ticks it
  every animation frame.
- `src/vision/ballArt.ts`, `render.ts`: balls and scenes drawn on a canvas in
  code (original drawings, no image files).
- `src/components/SportVisionScreen.tsx`, `SportVisionPlay.tsx`: setup, play,
  result.
- `BodySwipeSession` takes a `customScreen` so Sport Vision reuses the camera
  setup, still reading and camera-off rules of the other body modes.

## Trying it

On a Vercel preview, set for **Preview** only:

- `VITE_ENABLE_SPORT_VISION` = `true`
- `VITE_ENABLE_BODY_MODES` = `true` (only for camera play)

Redeploy the preview, open it on the phone, tap **Sport Vision (beta)** on the
home screen (or add `?view=sport-vision` to the address).

On a Windows computer (Command Prompt, in the GameSpeed folder):

```
git fetch origin
git checkout feat/sport-vision-lab
npm ci
set VITE_ENABLE_SPORT_VISION=true
set VITE_ENABLE_BODY_MODES=true
npm run dev
```

Then open the address it prints, followed by `?view=sport-vision`. The camera
works on the computer at that address; a phone needs the https preview.

## Not done yet

- No phone test yet: ball sizes, speeds and camera timing need a real device.
- Scenario speeds are warm-up speeds chosen by reasoning, not measured.
- The ball art is simple and drawn in code; a designer pass would help.
