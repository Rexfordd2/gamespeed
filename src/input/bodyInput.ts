/**
 * Body input for camera modes.
 *
 * Turns MediaPipe pose landmarks into simple moves: lean or step left and right,
 * jump, and squat. It never records or stores video: it only sees one frame of
 * landmarks at a time and keeps a short still reading.
 *
 * The reader is the same as Vanta's live movement module
 * (src/lib/capture/live-movement.ts), with the thresholds from the Movement lab
 * prototype tested on Dec 26. The two apps don't share code, so keep the two
 * copies in step when the thresholds change.
 */

export type MovementLane = -1 | 0 | 1;

export type LiveMovementSensitivity = 'low' | 'medium' | 'high';

export const LIVE_MOVEMENT_SENSITIVITY_SCALE: Record<LiveMovementSensitivity, number> = {
  low: 1.25,
  medium: 1,
  high: 0.75,
};

/** Frames of stillness needed before the still reading is taken (~1 s at 30 fps). */
export const LIVE_MOVEMENT_CALIBRATION_FRAMES = 30;

/** Landmarks the reader needs: shoulders (11, 12) and hips (23, 24). */
const SHOULDER_LEFT = 11;
const SHOULDER_RIGHT = 12;
const HIP_LEFT = 23;
const HIP_RIGHT = 24;
const REQUIRED_POINTS = [SHOULDER_LEFT, SHOULDER_RIGHT, HIP_LEFT, HIP_RIGHT] as const;
const MIN_VISIBILITY = 0.55;
const STILL_TOLERANCE = 0.012;
const SMOOTHING = 0.55;

export type PoseLandmarkLike = {
  x: number;
  y: number;
  visibility?: number;
};

/** Body reading in mirrored screen space (x grows to the player's right). */
export type BodyReading = {
  /** Shoulder centre x. */
  sx: number;
  /** Shoulder centre y. */
  sy: number;
  /** Hip centre y. */
  hy: number;
  /** Shoulder width. */
  sw: number;
};

export type BodyBaseline = BodyReading & {
  /** Torso length (hip y minus shoulder y), never below 0.08. */
  torso: number;
};

export type LiveMovementStatus =
  | 'no_body'
  | 'partial_body'
  | 'calibrating'
  | 'ready';

export type LiveMovementState = {
  status: LiveMovementStatus;
  /** 0 to 1 while calibrating. */
  calibrationProgress: number;
  lane: MovementLane;
  jump: boolean;
  squat: boolean;
};

const IDLE_STATE: LiveMovementState = {
  status: 'no_body',
  calibrationProgress: 0,
  lane: 0,
  jump: false,
  squat: false,
};

function visible(landmarks: readonly PoseLandmarkLike[], index: number): boolean {
  const point = landmarks[index];
  if (!point) return false;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  return (point.visibility ?? 0) > MIN_VISIBILITY;
}

/**
 * Reads shoulders and hips from one frame. Returns null when they are not all
 * in view. x is mirrored so a lean to the player's right is a positive change,
 * matching a selfie-view picture.
 */
export function readBody(
  landmarks: readonly PoseLandmarkLike[] | null | undefined
): BodyReading | null {
  if (!landmarks || landmarks.length === 0) return null;
  if (!REQUIRED_POINTS.every((index) => visible(landmarks, index))) return null;
  const x = (index: number) => 1 - landmarks[index]!.x;
  const sx = (x(SHOULDER_LEFT) + x(SHOULDER_RIGHT)) / 2;
  const sy = (landmarks[SHOULDER_LEFT]!.y + landmarks[SHOULDER_RIGHT]!.y) / 2;
  const hy = (landmarks[HIP_LEFT]!.y + landmarks[HIP_RIGHT]!.y) / 2;
  const sw = Math.abs(x(SHOULDER_LEFT) - x(SHOULDER_RIGHT));
  return { sx, sy, hy, sw };
}

export function hasAnyBody(landmarks: readonly PoseLandmarkLike[] | null | undefined): boolean {
  return Boolean(landmarks && landmarks.length > 0);
}

type CalibrationSum = {
  frames: number;
  sx: number;
  sy: number;
  hy: number;
  sw: number;
  previous: BodyReading | null;
};

function emptyCalibration(): CalibrationSum {
  return { frames: 0, sx: 0, sy: 0, hy: 0, sw: 0, previous: null };
}

export type LiveMovementReader = {
  /** Feed one frame of landmarks (or null when no person was found). */
  update(landmarks: readonly PoseLandmarkLike[] | null | undefined): LiveMovementState;
  /** Drop the still reading and take a new one. */
  recalibrate(): void;
  setSensitivity(level: LiveMovementSensitivity): void;
  getState(): LiveMovementState;
  getBaseline(): BodyBaseline | null;
};

export function createLiveMovementReader(
  options: { sensitivity?: LiveMovementSensitivity; calibrationFrames?: number } = {}
): LiveMovementReader {
  const calibrationFrames = Math.max(1, options.calibrationFrames ?? LIVE_MOVEMENT_CALIBRATION_FRAMES);
  let scale = LIVE_MOVEMENT_SENSITIVITY_SCALE[options.sensitivity ?? 'medium'];
  let calibration: CalibrationSum | null = emptyCalibration();
  let baseline: BodyBaseline | null = null;
  let smoothed: BodyReading | null = null;
  let lane: MovementLane = 0;
  let state: LiveMovementState = { ...IDLE_STATE, status: 'no_body' };

  function calibrate(body: BodyReading): LiveMovementState {
    const sum = calibration ?? emptyCalibration();
    calibration = sum;
    const previous = sum.previous;
    const still =
      !previous ||
      (Math.abs(body.sx - previous.sx) < STILL_TOLERANCE &&
        Math.abs(body.sy - previous.sy) < STILL_TOLERANCE);
    sum.previous = body;
    if (!still) {
      calibration = { ...emptyCalibration(), previous: body };
      return { ...IDLE_STATE, status: 'calibrating', calibrationProgress: 0 };
    }
    sum.frames += 1;
    sum.sx += body.sx;
    sum.sy += body.sy;
    sum.hy += body.hy;
    sum.sw += body.sw;
    if (sum.frames < calibrationFrames) {
      return {
        ...IDLE_STATE,
        status: 'calibrating',
        calibrationProgress: Math.min(1, sum.frames / calibrationFrames),
      };
    }
    const sy = sum.sy / sum.frames;
    const hy = sum.hy / sum.frames;
    baseline = {
      sx: sum.sx / sum.frames,
      sy,
      hy,
      sw: Math.max(0.05, sum.sw / sum.frames),
      torso: Math.max(0.08, hy - sy),
    };
    calibration = null;
    smoothed = { ...body };
    lane = 0;
    return { status: 'ready', calibrationProgress: 1, lane: 0, jump: false, squat: false };
  }

  function read(body: BodyReading, base: BodyBaseline): LiveMovementState {
    const s = smoothed ?? { ...body };
    s.sx = s.sx * (1 - SMOOTHING) + body.sx * SMOOTHING;
    s.sy = s.sy * (1 - SMOOTHING) + body.sy * SMOOTHING;
    s.hy = s.hy * (1 - SMOOTHING) + body.hy * SMOOTHING;
    smoothed = s;

    const lateral = (s.sx - base.sx) / base.sw;
    const shoulderRise = (base.sy - s.sy) / base.torso;
    const hipRise = (base.hy - s.hy) / base.torso;
    const enter = 0.42 * scale;
    const leave = 0.25 * scale;

    // A buffer zone between enter and leave keeps the lane from flickering.
    if (lane === 0) {
      if (lateral > enter) lane = 1;
      else if (lateral < -enter) lane = -1;
    } else if (Math.abs(lateral) < leave) {
      lane = 0;
    } else if (lane === 1 && lateral < -enter) {
      lane = -1;
    } else if (lane === -1 && lateral > enter) {
      lane = 1;
    }

    // A jump lifts shoulders and hips together; a squat drops the shoulders.
    const jump = shoulderRise > 0.2 * scale && hipRise > 0.14 * scale;
    const squat = shoulderRise < -0.3 * scale;
    return { status: 'ready', calibrationProgress: 1, lane, jump, squat };
  }

  return {
    update(landmarks) {
      const body = readBody(landmarks);
      if (!body) {
        // Keep the still reading, but stop reporting moves until the body is back.
        state = {
          ...IDLE_STATE,
          status: hasAnyBody(landmarks) ? 'partial_body' : 'no_body',
          calibrationProgress: calibration
            ? Math.min(1, calibration.frames / calibrationFrames)
            : baseline
              ? 1
              : 0,
        };
        return state;
      }
      state = baseline && !calibration ? read(body, baseline) : calibrate(body);
      return state;
    },
    recalibrate() {
      calibration = emptyCalibration();
      baseline = null;
      smoothed = null;
      lane = 0;
      state = { ...IDLE_STATE, status: 'calibrating' };
    },
    setSensitivity(level) {
      scale = LIVE_MOVEMENT_SENSITIVITY_SCALE[level];
    },
    getState() {
      return state;
    },
    getBaseline() {
      return baseline;
    },
  };
}

export type BodyGesture = 'left' | 'right' | 'up' | 'down';

export const BODY_SQUAT_HOLD_MS = 200;
export const BODY_GESTURE_COOLDOWN_MS = 250;

export type BodyGestureDetector = {
  /** Feed the reader's latest state; returns a move once, as it starts. */
  update(state: LiveMovementState, nowMs: number): BodyGesture | null;
  reset(): void;
};

/**
 * Turns the reader's lane, jump and squat into one-off Swipe Strike moves.
 * A lean counts once as it crosses into a side, a jump once as it leaves the
 * ground, and a squat once it has been held briefly, so a wobble isn't a move.
 */
export function createBodyGestureDetector(
  options: { squatHoldMs?: number; cooldownMs?: number } = {},
): BodyGestureDetector {
  const squatHoldMs = options.squatHoldMs ?? BODY_SQUAT_HOLD_MS;
  const cooldownMs = options.cooldownMs ?? BODY_GESTURE_COOLDOWN_MS;
  let previousLane: MovementLane = 0;
  let previousJump = false;
  let squatSince: number | null = null;
  let squatFired = false;
  let lastGestureAt = Number.NEGATIVE_INFINITY;

  const reset = () => {
    previousLane = 0;
    previousJump = false;
    squatSince = null;
    squatFired = false;
  };

  return {
    update(state, nowMs) {
      if (state.status !== 'ready') {
        reset();
        return null;
      }
      let gesture: BodyGesture | null = null;
      if (state.lane !== previousLane && state.lane !== 0) {
        gesture = state.lane === -1 ? 'left' : 'right';
      } else if (state.jump && !previousJump) {
        gesture = 'up';
      }
      if (state.squat) {
        if (squatSince === null) squatSince = nowMs;
        if (!squatFired && nowMs - squatSince >= squatHoldMs) {
          squatFired = true;
          gesture = gesture ?? 'down';
        }
      } else {
        squatSince = null;
        squatFired = false;
      }
      previousLane = state.lane;
      previousJump = state.jump;
      if (gesture && nowMs - lastGestureAt < cooldownMs) return null;
      if (gesture) lastGestureAt = nowMs;
      return gesture;
    },
    reset,
  };
}

/** Body rounds give a longer window: about 1.6 s easing to 1.1 s, as in the lab. */
export const getBodySwipeLifespanSeconds = (roundProgress: number): number => {
  const progress = Math.min(1, Math.max(0, roundProgress));
  return Number(Math.max(1.1, 1.6 - 0.5 * progress).toFixed(3));
};

/** Pause after each body move so the player can come back to the middle. */
export const BODY_RESET_GAP_MS = 600;
/** Body rounds never spawn faster than this, whatever the streak. */
export const BODY_MIN_SPAWN_INTERVAL_MS = 900;

/**
 * Timing window for a body move. The camera adds delay and a lean takes longer
 * than a flick, so the window opens a little later and stays open to the end.
 */
export const getBodySwipeTimingWindow = (targetLifespanMs: number) => ({
  openAtMs: Math.round(Math.min(250, Math.max(120, targetLifespanMs * 0.12))),
  closeAtMs: Math.round(Math.max(300, targetLifespanMs - 40)),
});

/** Arrow keys as a backup for testing on a laptop. */
export const gestureFromKey = (key: string): BodyGesture | null => {
  switch (key) {
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    default:
      return null;
  }
};
