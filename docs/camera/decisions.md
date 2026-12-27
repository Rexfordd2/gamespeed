# Camera decisions (GameSpeed)

Each entry: the decision, why, and the date. Newest last.

1. **Body play is adults only during the beta** (2026-12-26). The same rule as
   Vanta's live games. GameSpeed has no profile age, so the player picks an age
   group on the device.
2. **Nothing from the camera leaves the phone** (2026-12-26). Frames are read for
   body points and dropped. Only the round's result is saved.
3. **Body rounds rank apart from touch** (2026-12-26). A whole-body move is not a
   finger tap, so body bests never replace touch bests.
4. **Body play sits behind one switch** (2026-12-26). `VITE_ENABLE_BODY_MODES`.
5. **Scan check uses body leans, not head turns** (2026-12-27). Peripheral Pulse
   body play reads leans and a squat or jump for the middle target. Head turns
   would need face points the body reader does not use.
6. **The microphone stays off** (2026-12-27). The camera is asked for with
   `audio: false`, and `vercel.json` adds `microphone=()`.
7. **No shared package with Vanta** (2026-12-27). The movement reader is a copy.
   A versioned movement contract and one shared fixture file keep the copies the
   same. See [movement-contract-v1.md](movement-contract-v1.md).
8. **The closest person is the player** (2026-12-27, contract v1). GameSpeed asks
   the tracker for one person; the same rule as Vanta is applied anyway so the
   two apps behave alike.
