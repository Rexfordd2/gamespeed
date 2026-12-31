/**
 * Head orientation from the existing pose landmarks (head-orientation-v1).
 *
 * This reads a coarse left or right head turn from points the body tracker
 * already finds: the nose (0), the eyes (2 and 5, outer corners 3 and 6), the
 * ears (7 and 8) and the shoulders (11 and 12). It adds no face tracker, no
 * face recognition and no identity matching. Nothing here is stored or sent:
 * each reading is worked out from one frame and dropped.
 *
 * What it measures, plainly: how far the nose has moved sideways from the
 * middle of the ears (or eyes), compared with a still reading taken at the
 * start, as a share of the head's width in the picture. That is an estimate of
 * which way the head is pointing. It is not eye gaze, not peripheral vision and
 * not attention.
 *
 * It also tells apart, from the same points:
 *   torso_rotation  the shoulders narrowed in the picture (the upper body turned)
 *   body_moved      the shoulders slid sideways, the player stepped nearer or
 *                   further, or the movement engine saw a lean, jump or squat
 *   unstable        the nose, the ear or eye pair or the shoulders are not
 *                   clearly in view
 *
 * Every threshold here is a game rule, picked for a comfortable turn well short
 * of the neck's range, not a physiological measurement. They need checking on
 * real phones before any of this is trusted (docs/camera/head-scan-check.md).
 */
import type { PoseLandmarkLike } from './bodyInput';

export const HEAD_ORIENTATION_VERSION = 'head-orientation-v1';

export const HEAD_POINTS = {
  nose: 0,
  leftEye: 2,
  leftEyeOuter: 3,
  rightEye: 5,
  rightEyeOuter: 6,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
} as const;

export type HeadSensitivity = 'low' | 'medium' | 'high';
export type HeadPairSource = 'ears' | 'eyes';
export type HeadDirection = 'left' | 'right';
export type HeadClassification =
  | 'neutral'
  | 'between'
  | 'head_left'
  | 'head_right'
  | 'torso_rotation'
  | 'body_moved'
  | 'unstable';
export type HeadTrackingQuality = 'good' | 'low' | 'lost';

export const HEAD_TUNING = {
  /** Nose and shoulders must be at least this visible. */
  minVisibility: 0.5,
  /** Each point of the ear or eye pair must be at least this visible. The far ear fades on a turn. */
  minPairVisibility: 0.35,
  /**
   * A turn is a nose offset of this share of the ear-to-ear width. With a
   * typical head the offset is roughly 0.65 x sin(turn angle), so medium is
   * near 18 degrees, low near 24 and high near 13: a comfortable turn, far
   * from the neck's range. Rough geometry, to be checked on phones.
   */
  turnThreshold: { low: 0.26, medium: 0.2, high: 0.15 } as Record<HeadSensitivity, number>,
  /** Within this, the head counts as back in the middle (near 7 degrees). */
  neutralBand: 0.08,
  /** Shoulders narrower than this share of the still reading (after allowing for distance) is a torso turn. */
  torsoTurn: 0.14,
  /** Shoulder midpoint moved more than this share of the still shoulder width. */
  bodyShift: 0.35,
  /** Distance change (head to shoulders height) beyond this share. */
  scaleChange: 0.2,
  /**
   * The eyes sit near the front of the face, so the nose moves much less
   * against them than against the ears. Their offset, as a share of eye width,
   * is scaled by this to match the ear scale. An anatomical estimate, to be
   * checked on phones.
   */
  eyeYawGain: 2.5,
  /** Reads needed for the still reading. */
  calibrationReads: 10,
  /** Spread allowed across the still reading, as shares of head width and shoulder width. */
  calibrationYawSpread: 0.06,
  calibrationShiftSpread: 0.08,
  /** Reads in a row needed to confirm a turn, a torso turn or a body move. */
  confirmReads: 2,
  /** Unreadable head points for longer than this count as lost tracking. */
  lostAfterMs: 200,
  /** A reading under this confidence is low quality. */
  goodConfidence: 0.5,
} as const;

/** One frame's head points, flipped when mirrored so a turn to the player's right is positive. */
export type HeadReading = {
  noseX: number;
  /** Nose sideways offset from the middle of each pair, when that pair is in view. */
  earOffset: number | null;
  eyeOffset: number | null;
  earWidth: number | null;
  eyeWidth: number | null;
  earMidY: number | null;
  eyeMidY: number | null;
  shoulderMidX: number;
  shoulderMidY: number;
  shoulderWidth: number;
  /** Lowest visibility of each pair, or 0 when that pair is not in view. */
  earVisibility: number;
  eyeVisibility: number;
  /** Lowest visibility among the nose, shoulders and the best pair in view. */
  confidence: number;
  source: HeadPairSource;
};

const point = (landmarks: readonly PoseLandmarkLike[], index: number, minVisibility: number) => {
  const p = landmarks[index];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const visibility = p.visibility ?? 0;
  return visibility >= minVisibility ? { x: p.x, y: p.y, visibility } : null;
};

/** Reads the head points from one frame, or null when the nose or shoulders are not in view or neither pair is. */
export function readHead(
  landmarks: readonly PoseLandmarkLike[] | null | undefined,
  options: { mirrored?: boolean } = {},
): HeadReading | null {
  if (!landmarks || landmarks.length < 13) return null;
  const mirrored = options.mirrored ?? true;
  const fx = (x: number) => (mirrored ? 1 - x : x);
  const nose = point(landmarks, HEAD_POINTS.nose, HEAD_TUNING.minVisibility);
  const ls = point(landmarks, HEAD_POINTS.leftShoulder, HEAD_TUNING.minVisibility);
  const rs = point(landmarks, HEAD_POINTS.rightShoulder, HEAD_TUNING.minVisibility);
  if (!nose || !ls || !rs) return null;
  const le = point(landmarks, HEAD_POINTS.leftEar, HEAD_TUNING.minPairVisibility);
  const re = point(landmarks, HEAD_POINTS.rightEar, HEAD_TUNING.minPairVisibility);
  const leo =
    point(landmarks, HEAD_POINTS.leftEyeOuter, HEAD_TUNING.minPairVisibility) ??
    point(landmarks, HEAD_POINTS.leftEye, HEAD_TUNING.minPairVisibility);
  const reo =
    point(landmarks, HEAD_POINTS.rightEyeOuter, HEAD_TUNING.minPairVisibility) ??
    point(landmarks, HEAD_POINTS.rightEye, HEAD_TUNING.minPairVisibility);
  const noseX = fx(nose.x);
  const pair = (a: typeof le, b: typeof le) =>
    a && b
      ? {
          offset: noseX - (fx(a.x) + fx(b.x)) / 2,
          width: Math.abs(fx(a.x) - fx(b.x)),
          midY: (a.y + b.y) / 2,
          visibility: Math.min(a.visibility, b.visibility),
        }
      : null;
  const ears = pair(le, re);
  const eyes = pair(leo, reo);
  const best = ears ?? eyes;
  if (!best || best.width <= 0) return null;
  const shoulderWidth = Math.abs(fx(ls.x) - fx(rs.x));
  if (!(shoulderWidth > 0)) return null;
  const pairVisibility = Math.max(ears?.visibility ?? 0, eyes?.visibility ?? 0);
  const base = Math.min(nose.visibility, ls.visibility, rs.visibility);
  return {
    noseX,
    earOffset: ears?.offset ?? null,
    eyeOffset: eyes?.offset ?? null,
    earWidth: ears?.width ?? null,
    eyeWidth: eyes?.width ?? null,
    earMidY: ears?.midY ?? null,
    eyeMidY: eyes?.midY ?? null,
    shoulderMidX: (fx(ls.x) + fx(rs.x)) / 2,
    shoulderMidY: (ls.y + rs.y) / 2,
    shoulderWidth,
    earVisibility: ears?.visibility ?? 0,
    eyeVisibility: eyes?.visibility ?? 0,
    confidence: Math.min(base, pairVisibility),
    source:
      ears && (!eyes || ears.visibility >= Math.min(HEAD_TUNING.goodConfidence, eyes.visibility)) ? 'ears' : 'eyes',
  };
}

/** The still reading: where the head and shoulders sat while the player faced the phone. */
export type HeadBaseline = {
  earOffset: number | null;
  eyeOffset: number | null;
  /** Ear-to-ear and outer eye widths in the still reading; null when that pair was not in view. */
  earWidth: number | null;
  eyeWidth: number | null;
  /** Vertical distance from the ear or eye line to the shoulders: a distance reference that a head turn does not change. */
  neck: number;
  neckSource: HeadPairSource;
  shoulderMidX: number;
  shoulderWidth: number;
};

const mean = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values);

/** Builds a still reading from steady reads, or null when they are not steady enough. */
export function buildHeadBaseline(reads: readonly HeadReading[]): HeadBaseline | null {
  if (reads.length === 0) return null;
  const withEars = reads.filter(r => r.earOffset != null && r.earWidth != null && r.earMidY != null);
  const withEyes = reads.filter(r => r.eyeOffset != null && r.eyeWidth != null && r.eyeMidY != null);
  const useEars = withEars.length === reads.length;
  if (!useEars && withEyes.length !== reads.length) return null;
  const earWidth = withEars.length === reads.length ? mean(withEars.map(r => r.earWidth!)) : null;
  const eyeWidth = withEyes.length === reads.length ? mean(withEyes.map(r => r.eyeWidth!)) : null;
  // One unit of turn, in picture width, for the pair the still reading rests on.
  const yawUnit = useEars ? earWidth! : eyeWidth! / HEAD_TUNING.eyeYawGain;
  if (!(yawUnit > 0)) return null;
  const offsets = useEars ? withEars.map(r => r.earOffset!) : withEyes.map(r => r.eyeOffset!);
  if (spread(offsets) / yawUnit > HEAD_TUNING.calibrationYawSpread) return null;
  const shoulderWidth = mean(reads.map(r => r.shoulderWidth));
  if (spread(reads.map(r => r.shoulderMidX)) / shoulderWidth > HEAD_TUNING.calibrationShiftSpread) return null;
  const neckSource: HeadPairSource = useEars ? 'ears' : 'eyes';
  const neck = mean(reads.map(r => r.shoulderMidY - (useEars ? r.earMidY! : r.eyeMidY!)));
  if (!(neck > 0)) return null;
  return {
    earOffset: withEars.length === reads.length ? mean(withEars.map(r => r.earOffset!)) : null,
    eyeOffset: withEyes.length === reads.length ? mean(withEyes.map(r => r.eyeOffset!)) : null,
    earWidth,
    eyeWidth,
    neck,
    neckSource,
    shoulderMidX: mean(reads.map(r => r.shoulderMidX)),
    shoulderWidth,
  };
}

export type HeadMeasures = {
  /** Signed head turn as a share of head width; positive is toward the player's right. Null when unreadable. */
  yaw: number | null;
  /** How much narrower the shoulders look than in the still reading, after allowing for distance. */
  torsoTurn: number;
  /** Sideways shoulder movement as a share of the still shoulder width. */
  shift: number;
  /** Distance change, as a share (0 is the same distance). */
  scaleChange: number;
  yawSource: HeadPairSource | null;
  /** Lowest visibility among the nose, shoulders and the pair used for the turn. */
  confidence: number;
};

/** Compares one reading with the still reading. */
export function measureHead(reading: HeadReading, baseline: HeadBaseline): HeadMeasures {
  const neckY = baseline.neckSource === 'ears' ? reading.earMidY : reading.eyeMidY;
  const fallbackY = reading.earMidY ?? reading.eyeMidY;
  const neckNow = reading.shoulderMidY - (neckY ?? fallbackY ?? reading.shoulderMidY);
  const scale = neckNow > 0 ? neckNow / baseline.neck : 1;
  let yaw: number | null = null;
  let yawSource: HeadPairSource | null = null;
  const earsOk = reading.earOffset != null && baseline.earOffset != null && baseline.earWidth != null;
  const eyesOk = reading.eyeOffset != null && baseline.eyeOffset != null && baseline.eyeWidth != null;
  // The far ear fades on a turn; the eyes take over when they are seen more clearly.
  const useEars = earsOk && (!eyesOk || reading.earVisibility >= Math.min(HEAD_TUNING.goodConfidence, reading.eyeVisibility));
  if (useEars) {
    yaw = (reading.earOffset! - baseline.earOffset!) / (baseline.earWidth! * scale);
    yawSource = 'ears';
  } else if (eyesOk) {
    yaw = (HEAD_TUNING.eyeYawGain * (reading.eyeOffset! - baseline.eyeOffset!)) / (baseline.eyeWidth! * scale);
    yawSource = 'eyes';
  }
  const base = reading.confidence;
  const pairVisibility = yawSource === 'ears' ? reading.earVisibility : yawSource === 'eyes' ? reading.eyeVisibility : 0;
  return {
    yaw,
    torsoTurn: 1 - reading.shoulderWidth / (baseline.shoulderWidth * scale),
    shift: Math.abs(reading.shoulderMidX - baseline.shoulderMidX) / baseline.shoulderWidth,
    scaleChange: scale - 1,
    yawSource,
    confidence: Math.min(base, pairVisibility),
  };
}

/** Sorts one comparison into a single class. Body and torso moves come first, because the head turns with them. */
export function classifyHead(
  measures: HeadMeasures | null,
  options: { sensitivity: HeadSensitivity; bodyMoving?: boolean },
): HeadClassification {
  if (!measures || measures.yaw == null) return 'unstable';
  if (
    options.bodyMoving ||
    measures.shift > HEAD_TUNING.bodyShift ||
    Math.abs(measures.scaleChange) > HEAD_TUNING.scaleChange
  ) {
    return 'body_moved';
  }
  if (measures.torsoTurn > HEAD_TUNING.torsoTurn) return 'torso_rotation';
  const turn = HEAD_TUNING.turnThreshold[options.sensitivity];
  if (measures.yaw >= turn) return 'head_right';
  if (measures.yaw <= -turn) return 'head_left';
  if (Math.abs(measures.yaw) <= HEAD_TUNING.neutralBand) return 'neutral';
  return 'between';
}

export type HeadEvent =
  | { kind: 'head'; direction: HeadDirection; startedAtMs: number; confidence: number }
  | { kind: 'torso_rotation' | 'body_moved'; startedAtMs: number; confidence: number };

export type HeadTrackerState = {
  status: 'no_head' | 'calibrating' | 'ready';
  calibrationProgress: number;
  classification: HeadClassification;
  trackingQuality: HeadTrackingQuality;
  confidence: number;
  measures: HeadMeasures | null;
  source: HeadPairSource | null;
};

export type HeadTracker = {
  /**
   * Feed one tracker read. bodyMoving is the movement engine's view (a lean,
   * jump or squat held). Returns the state and at most one confirmed event; a
   * new event comes only after the head is back in the middle.
   */
  update(
    landmarks: readonly PoseLandmarkLike[] | null | undefined,
    nowMs: number,
    options?: { bodyMoving?: boolean },
  ): { state: HeadTrackerState; event: HeadEvent | null };
  recalibrate(): void;
  setSensitivity(level: HeadSensitivity): void;
  state(): HeadTrackerState;
};

export function createHeadTracker(options: { sensitivity?: HeadSensitivity; mirrored?: boolean } = {}): HeadTracker {
  let sensitivity: HeadSensitivity = options.sensitivity ?? 'medium';
  const mirrored = options.mirrored ?? true;
  let calibrationReads: HeadReading[] = [];
  let baseline: HeadBaseline | null = null;
  let armed = true;
  let candidate: { cls: HeadClassification; count: number; firstAtMs: number; minConfidence: number } | null = null;
  let excursion: { sign: 1 | -1; startedAtMs: number } | null = null;
  let unreadableSince: number | null = null;
  let current: HeadTrackerState = {
    status: 'no_head',
    calibrationProgress: 0,
    classification: 'unstable',
    trackingQuality: 'lost',
    confidence: 0,
    measures: null,
    source: null,
  };

  const resetMotion = () => {
    armed = true;
    candidate = null;
    excursion = null;
  };

  const qualityFor = (nowMs: number, readable: boolean, confidence: number): HeadTrackingQuality => {
    if (readable) {
      unreadableSince = null;
      return confidence >= HEAD_TUNING.goodConfidence ? 'good' : 'low';
    }
    unreadableSince ??= nowMs;
    return nowMs - unreadableSince > HEAD_TUNING.lostAfterMs ? 'lost' : 'low';
  };

  return {
    update(landmarks, nowMs, updateOptions = {}) {
      const reading = readHead(landmarks, { mirrored });
      if (!baseline) {
        if (!reading) {
          calibrationReads = [];
        } else {
          calibrationReads.push(reading);
          if (calibrationReads.length >= HEAD_TUNING.calibrationReads) {
            baseline = buildHeadBaseline(calibrationReads);
            // Not steady enough: keep the newest half and keep reading.
            if (!baseline) calibrationReads = calibrationReads.slice(-Math.floor(HEAD_TUNING.calibrationReads / 2));
          }
        }
        const quality = qualityFor(nowMs, reading != null, reading?.confidence ?? 0);
        current = {
          status: baseline ? 'ready' : reading ? 'calibrating' : 'no_head',
          calibrationProgress: baseline ? 1 : Math.min(1, calibrationReads.length / HEAD_TUNING.calibrationReads),
          classification: baseline ? 'neutral' : 'unstable',
          trackingQuality: quality,
          confidence: reading?.confidence ?? 0,
          measures: null,
          source: reading?.source ?? null,
        };
        if (baseline) resetMotion();
        return { state: current, event: null };
      }

      const measures = reading ? measureHead(reading, baseline) : null;
      const classification = classifyHead(measures, { sensitivity, bodyMoving: updateOptions.bodyMoving });
      const confidence = measures?.confidence ?? 0;
      const quality = qualityFor(nowMs, classification !== 'unstable', confidence);

      // When did this turn begin: the first read that left the middle on this side.
      const yaw = measures?.yaw;
      if (yaw == null || Math.abs(yaw) <= HEAD_TUNING.neutralBand) {
        excursion = null;
      } else {
        const sign: 1 | -1 = yaw > 0 ? 1 : -1;
        if (!excursion || excursion.sign !== sign) excursion = { sign, startedAtMs: nowMs };
      }

      let event: HeadEvent | null = null;
      if (classification === 'neutral') {
        armed = true;
        candidate = null;
      } else if (
        classification === 'head_left' ||
        classification === 'head_right' ||
        classification === 'torso_rotation' ||
        classification === 'body_moved'
      ) {
        if (candidate && candidate.cls === classification) {
          candidate.count += 1;
          candidate.minConfidence = Math.min(candidate.minConfidence, confidence);
        } else {
          candidate = { cls: classification, count: 1, firstAtMs: nowMs, minConfidence: confidence };
        }
        if (armed && candidate.count >= HEAD_TUNING.confirmReads) {
          armed = false;
          if (classification === 'head_left' || classification === 'head_right') {
            event = {
              kind: 'head',
              direction: classification === 'head_left' ? 'left' : 'right',
              startedAtMs: Math.min(excursion?.startedAtMs ?? candidate.firstAtMs, candidate.firstAtMs),
              confidence: candidate.minConfidence,
            };
          } else {
            event = { kind: classification, startedAtMs: candidate.firstAtMs, confidence: candidate.minConfidence };
          }
        }
      } else {
        // between or unstable: no new class to confirm.
        candidate = null;
      }

      current = {
        status: 'ready',
        calibrationProgress: 1,
        classification,
        trackingQuality: quality,
        confidence,
        measures,
        source: measures?.yawSource ?? null,
      };
      return { state: current, event };
    },
    recalibrate() {
      calibrationReads = [];
      baseline = null;
      unreadableSince = null;
      resetMotion();
      current = { ...current, status: 'no_head', calibrationProgress: 0, classification: 'unstable', measures: null };
    },
    setSensitivity(level) {
      sensitivity = level;
    },
    state: () => current,
  };
}
