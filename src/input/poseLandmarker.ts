/**
 * Browser MediaPipe pose tracker for live camera modes.
 *
 * Loads the WASM runtime and the lite pose model from this site's own
 * /mediapipe/ folder (staged by scripts/sync-mediapipe-assets.mjs), the same
 * setup Vanta uses. VIDEO mode only: frames must arrive with timestamps that
 * only go up.
 */

/** Must match the @mediapipe/tasks-vision version in package.json. */
export const TASKS_VISION_VERSION = '0.10.21';
export const MEDIAPIPE_WASM_BASE = '/mediapipe/wasm';
export const POSE_LITE_MODEL_PATH = '/mediapipe/models/pose_landmarker_lite.task';

type Landmarker = import('@mediapipe/tasks-vision').PoseLandmarker;

let singleton: Promise<Landmarker | null> | null = null;
let instance: Landmarker | null = null;
/** Bumped on dispose so an init that is still loading closes itself. */
let generation = 0;

async function assetsReachable(): Promise<boolean> {
  if (typeof fetch !== 'function') return true;
  try {
    const [wasm, model] = await Promise.all([
      fetch(`${MEDIAPIPE_WASM_BASE}/vision_wasm_internal.wasm`, { method: 'HEAD' }),
      fetch(POSE_LITE_MODEL_PATH, { method: 'HEAD' }),
    ]);
    return wasm.ok && model.ok;
  } catch {
    return false;
  }
}

const closeQuietly = (landmarker: Landmarker | null) => {
  try {
    landmarker?.close();
  } catch {
    // Already closed.
  }
};

async function createLandmarker(startedGeneration: number): Promise<Landmarker | null> {
  try {
    if (!(await assetsReachable())) return null;
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_BASE);
    if (startedGeneration !== generation) return null;
    const create = (delegate: 'CPU' | 'GPU') =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_LITE_MODEL_PATH, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.25,
        minPosePresenceConfidence: 0.25,
        minTrackingConfidence: 0.25,
      });
    let landmarker: Landmarker;
    try {
      landmarker = await create('GPU');
    } catch {
      landmarker = await create('CPU');
    }
    if (startedGeneration !== generation) {
      closeQuietly(landmarker);
      return null;
    }
    return landmarker;
  } catch {
    return null;
  }
}

let lastVideoTimestampMs = 0;

/**
 * Timestamp for detectForVideo. MediaPipe rejects a timestamp that is not
 * higher than the last one it saw, and the tracker outlives one session, so
 * every caller takes its timestamps from this one rising clock.
 */
export function nextVideoTimestampMs(nowMs: number): number {
  const next = Math.max(lastVideoTimestampMs + 1, Math.round(nowMs));
  lastVideoTimestampMs = next;
  return next;
}

/** Starts (once) and returns the live pose tracker, or null when it can't load. */
export function getPoseLandmarker(): Promise<Landmarker | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!singleton) {
    const startedGeneration = generation;
    singleton = createLandmarker(startedGeneration).then(landmarker => {
      if (startedGeneration === generation) {
        instance = landmarker;
        // A failed load is not kept, so the next start tries again instead of
        // getting the same null until the mode is closed (weak signal, slow phone).
        if (!landmarker) singleton = null;
      }
      return landmarker;
    });
  }
  return singleton;
}

/** Frees the tracker when a camera mode closes. */
export function disposePoseLandmarker(): void {
  generation += 1;
  closeQuietly(instance);
  instance = null;
  singleton = null;
}
