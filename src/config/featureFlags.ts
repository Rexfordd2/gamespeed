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
