/**
 * Feature switches read at build time from Vite env.
 *
 * Body modes (camera control) stay off unless VITE_ENABLE_BODY_MODES is "true",
 * so they can be tried on a preview deploy before any athlete sees them.
 */
const isOn = (value: string | undefined): boolean => value?.trim().toLowerCase() === 'true';

export const bodyModesEnabled = (): boolean => isOn(import.meta.env.VITE_ENABLE_BODY_MODES);

/**
 * Body Reaction Benchmark trials (the shared camera-estimated timing judge, simple
 * and choice trials). Off unless VITE_ENABLE_BODY_REACTION_TRIALS is "true", and
 * only with body modes on. When off, a body Reaction Benchmark plays as before.
 */
export const bodyReactionTrialsEnabled = (): boolean =>
  bodyModesEnabled() && isOn(import.meta.env.VITE_ENABLE_BODY_REACTION_TRIALS);

/**
 * Scan Check by head turn in Peripheral Pulse (experimental): estimated
 * head-orientation response training from the existing pose points. Off unless
 * VITE_ENABLE_HEAD_SCAN_CHECK is "true", and only with body modes on. When off,
 * a body Peripheral Pulse plays the existing lean-and-jump Scan check.
 */
export const headScanCheckEnabled = (): boolean =>
  bodyModesEnabled() && isOn(import.meta.env.VITE_ENABLE_HEAD_SCAN_CHECK);

/**
 * Voice lab (preview only): open with ?view=voice-lab. Voice commands and the
 * Call It drill are tried with tapped or typed phrases through the mock
 * adapter; the microphone is never used. Off unless VITE_ENABLE_VOICE_LAB is
 * "true".
 */
export const voiceLabEnabled = (): boolean => isOn(import.meta.env.VITE_ENABLE_VOICE_LAB);

/**
 * Live voice commands. Reserved: even when "true", the browser adapter stays
 * off until LIVE_MICROPHONE_APPROVED is changed in a reviewed pull request and
 * the microphone Permissions-Policy is changed for previews.
 */
export const voiceCommandsEnabled = (): boolean => isOn(import.meta.env.VITE_ENABLE_VOICE_COMMANDS);

/**
 * Sport Vision (beta): sport ball flights for eye warm-ups, open from the home
 * screen or ?view=sport-vision. Off unless VITE_ENABLE_SPORT_VISION is "true".
 * Its camera version also needs body modes on and the 18+ age group.
 */
export const sportVisionEnabled = (): boolean => isOn(import.meta.env.VITE_ENABLE_SPORT_VISION);
