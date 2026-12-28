/**
 * Scan Check by head turn (experimental): estimated head-orientation response
 * training, played in Peripheral Pulse with the phone camera.
 *
 * A left or right cue shows after a random wait; the athlete turns their head
 * toward it, keeping the shoulders and feet still, then faces the phone again
 * before the next cue. Timing uses the shared reaction-trial judge (choice
 * trials) and the shared round flow in reactionSession.ts, unchanged. The head
 * reading comes from headOrientation.ts.
 *
 * What this is not: it does not measure eye gaze, peripheral vision, visual
 * attention or thinking speed. Every time is a camera estimate from the cue on
 * screen to the first camera frame of the turn, camera delay included. Results
 * stay on the screen: nothing is saved, synced or sent, and no head points are
 * kept.
 */
import type { PoseLandmarkLike } from './bodyInput';
import type { CueStyle } from '../types/game';
import {
  createHeadTracker,
  type HeadClassification,
  type HeadSensitivity,
  type HeadTrackerState,
  type HeadTrackingQuality,
} from './headOrientation';
import { createReactionSession, type ReactionSessionFrame, type ReactionSessionPhase } from './reactionSession';
import { trialMedian, type TrialDirection, type TrialOutcome, type TrialTrackingQuality } from './reactionTrial';
import { BODY_TRIAL_HOLD_MS, BODY_TRIAL_MAX_DELAY_MS, BODY_TRIAL_MIN_DELAY_MS, BODY_TRIAL_RULES } from './bodyReactionTrials';

export const HEAD_SCAN_VERSION = 'head-scan-v1';
export const HEAD_SCAN_ROUND_COUNT = 10;
export const HEAD_SCAN_PRACTICE_COUNT = 3;
/** Same timing rules as the body trials: no new thresholds for head turns. */
export const HEAD_SCAN_RULES = BODY_TRIAL_RULES;
export const HEAD_SCAN_HOLD_MS = BODY_TRIAL_HOLD_MS;

export type HeadScanSide = 'left' | 'right';
export type HeadScanCause = 'torso_rotation' | 'body_moved';

export type HeadScanOptions = {
  cueStyle: CueStyle;
  sensitivity: HeadSensitivity;
  /** Cues get smaller and sit nearer the screen edge as the round goes on. Timing rules stay the same. */
  increasingDifficulty: boolean;
  practice: boolean;
};

export const DEFAULT_HEAD_SCAN_OPTIONS: HeadScanOptions = {
  cueStyle: 'visual',
  sensitivity: 'medium',
  increasingDifficulty: false,
  practice: true,
};

export type HeadScanRoundPlan = { cue: HeadScanSide; delayMs: number; practice: boolean; level: 0 | 1 | 2 };

/**
 * Random rounds: a 1.5 to 4 s wait each, never the same side three times in a
 * row, and each side used about as often. Practice rounds come first and are
 * left out of the summary.
 */
export const buildHeadScanRounds = (
  options: Pick<HeadScanOptions, 'practice' | 'increasingDifficulty'>,
  random: () => number = Math.random,
  count = HEAD_SCAN_ROUND_COUNT,
): HeadScanRoundPlan[] => {
  const practiceCount = options.practice ? HEAD_SCAN_PRACTICE_COUNT : 0;
  const total = practiceCount + count;
  const plans: HeadScanRoundPlan[] = [];
  const used = { left: 0, right: 0 };
  for (let i = 0; i < total; i += 1) {
    const delayMs = Math.round(BODY_TRIAL_MIN_DELAY_MS + random() * (BODY_TRIAL_MAX_DELAY_MS - BODY_TRIAL_MIN_DELAY_MS));
    const last = plans[i - 1]?.cue;
    const twoInRow = last != null && plans[i - 2]?.cue === last;
    let cue: HeadScanSide = random() < 0.5 ? 'left' : 'right';
    if (twoInRow) cue = last === 'left' ? 'right' : 'left';
    else if (Math.abs(used.left - used.right) >= 2) cue = used.left < used.right ? 'left' : 'right';
    used[cue] += 1;
    const counted = i - practiceCount;
    const level: 0 | 1 | 2 =
      !options.increasingDifficulty || counted < 0 ? 0 : counted < count / 3 ? 0 : counted < (2 * count) / 3 ? 1 : 2;
    plans.push({ cue, delayMs, practice: i < practiceCount, level });
  }
  return plans;
};

export type HeadScanRoundResult = {
  cue: HeadScanSide;
  practice: boolean;
  outcome: TrialOutcome;
  /** Set when the move that decided the round was the upper body or the whole body, not the head. */
  cause: HeadScanCause | null;
};

export type HeadScanFrame = {
  nowMs: number;
  mediaTimeS: number | null;
  /**
   * The pose points of this read, or undefined when the tracker did not run on
   * this animation frame. null means it ran and found no one. Used here and
   * dropped; never stored.
   */
  landmarks: readonly PoseLandmarkLike[] | null | undefined;
  /** The movement engine's view of the same read; null when it did not run. */
  body: { ready: boolean; still: boolean; trackingQuality: TrialTrackingQuality } | null;
};

export type HeadScanSnapshot = {
  phase: ReactionSessionPhase;
  roundIndex: number;
  roundCount: number;
  cue: HeadScanSide | null;
  plan: HeadScanRoundPlan | null;
  results: readonly HeadScanRoundResult[];
  last: HeadScanRoundResult | null;
  head: HeadTrackerState;
};

export type HeadScanSession = {
  start(): HeadScanSnapshot;
  frame(frame: HeadScanFrame): HeadScanSnapshot;
  present(at: { atMs: number; mediaTimeS: number | null }): HeadScanSnapshot;
  pause(): HeadScanSnapshot;
  resume(): HeadScanSnapshot;
  recalibrate(): HeadScanSnapshot;
  setSensitivity(level: HeadSensitivity): void;
  snapshot(): HeadScanSnapshot;
};

const worst = (a: TrialTrackingQuality, b: HeadTrackingQuality): TrialTrackingQuality =>
  a === 'lost' || b === 'lost' ? 'lost' : a === 'low' || b === 'low' ? 'low' : 'good';

const NON_HEAD_DIRECTION: TrialDirection = 'up';

export function createHeadScanSession(input: {
  rounds: readonly HeadScanRoundPlan[];
  sensitivity?: HeadSensitivity;
  mirrored?: boolean;
}): HeadScanSession {
  const plans = input.rounds;
  const tracker = createHeadTracker({ sensitivity: input.sensitivity, mirrored: input.mirrored });
  const session = createReactionSession({
    kind: 'choice',
    rounds: plans.map(plan => ({ cue: plan.cue, delayMs: plan.delayMs })),
    rules: HEAD_SCAN_RULES,
    holdMs: HEAD_SCAN_HOLD_MS,
  });
  const results: HeadScanRoundResult[] = [];
  let lastClass: HeadClassification = 'unstable';

  /** frameCause: the non-head move confirmed on this same frame, if any. */
  const sync = (outcomes: readonly TrialOutcome[], frameCause: HeadScanCause | null = null) => {
    while (results.length < outcomes.length) {
      const index = results.length;
      const outcome = outcomes[index]!;
      const plan = plans[index]!;
      let cause: HeadScanCause | null = null;
      if (outcome.status === 'false_start' || outcome.status === 'low_confidence') cause = frameCause;
      results.push({ cue: plan.cue, practice: plan.practice, outcome, cause });
    }
  };

  const wrap = (snap: ReturnType<typeof session.snapshot>): HeadScanSnapshot => {
    const plan = plans[snap.roundIndex] ?? null;
    return {
      phase: snap.phase,
      roundIndex: snap.roundIndex,
      roundCount: snap.roundCount,
      cue: plan?.cue ?? null,
      plan,
      results: [...results],
      last: results[results.length - 1] ?? null,
      head: tracker.state(),
    };
  };

  return {
    start() {
      return wrap(session.start());
    },
    frame(f) {
      if (f.landmarks === undefined || f.body == null) {
        const snap = session.frame({
          nowMs: f.nowMs,
          mediaTimeS: null,
          detected: false,
          ready: false,
          neutral: false,
          trackingQuality: 'lost',
          event: null,
        });
        sync(snap.outcomes);
        return wrap(snap);
      }
      const { state, event } = tracker.update(f.landmarks, f.nowMs, { bodyMoving: !f.body.still });
      lastClass = state.classification;
      const quality = worst(f.body.trackingQuality, state.trackingQuality);
      let sessionEvent: ReactionSessionFrame['event'] = null;
      let frameCause: HeadScanCause | null = null;
      if (event?.kind === 'head') {
        sessionEvent = { direction: event.direction, startedAtMs: event.startedAtMs, confidence: event.confidence };
      } else if (event) {
        // The upper body or whole body moved: it can never answer a cue, so it
        // goes in with no confidence. Before the cue it is a false start; after
        // it the round is marked with the reason.
        frameCause = event.kind;
        sessionEvent = { direction: NON_HEAD_DIRECTION, startedAtMs: event.startedAtMs, confidence: 0 };
      }
      const snap = session.frame({
        nowMs: f.nowMs,
        mediaTimeS: f.mediaTimeS,
        detected: true,
        ready: f.body.ready && state.status === 'ready' && state.trackingQuality !== 'lost',
        neutral: state.classification === 'neutral' && f.body.still,
        trackingQuality: quality,
        event: sessionEvent,
      });
      sync(snap.outcomes, frameCause);
      return wrap(snap);
    },
    present(at) {
      const snap = session.present(at);
      const atCue: HeadScanCause | null =
        lastClass === 'torso_rotation' || lastClass === 'body_moved' ? lastClass : null;
      sync(snap.outcomes, atCue);
      return wrap(snap);
    },
    pause() {
      const snap = session.pause();
      sync(snap.outcomes);
      return wrap(snap);
    },
    resume() {
      tracker.recalibrate();
      return wrap(session.resume());
    },
    recalibrate() {
      tracker.recalibrate();
      return wrap(session.recalibrate());
    },
    setSensitivity(level) {
      tracker.setSensitivity(level);
    },
    snapshot: () => wrap(session.snapshot()),
  };
}

export type HeadScanSideSummary = { cued: number; correct: number; medianMs: number | null };

export type HeadScanSummary = {
  version: typeof HEAD_SCAN_VERSION;
  measurement: 'estimated_head_orientation_response';
  /** Counted rounds only; practice rounds are left out. */
  rounds: number;
  correct: number;
  directionErrors: number;
  medianMs: number | null;
  left: HeadScanSideSummary;
  right: HeadScanSideSummary;
  /** Turned toward each side after the cue, right or wrong. */
  turnedLeft: number;
  turnedRight: number;
  falseStarts: number;
  missed: number;
  trackingInterruptions: number;
  unclear: number;
  torsoRotations: number;
  bodyMoves: number;
};

const MIN_VALID = 3;

const sideSummary = (rows: readonly HeadScanRoundResult[], side: HeadScanSide): HeadScanSideSummary => {
  const cued = rows.filter(row => row.cue === side);
  const times = cued.flatMap(row => (row.outcome.status === 'valid' ? [row.outcome.responseMs] : []));
  return { cued: cued.length, correct: times.length, medianMs: times.length >= MIN_VALID ? trialMedian(times) : null };
};

/** The round's numbers, practice left out. No score, no rating and no comparison with anyone. */
export function summarizeHeadScan(all: readonly HeadScanRoundResult[]): HeadScanSummary {
  const rows = all.filter(row => !row.practice);
  const times = rows.flatMap(row => (row.outcome.status === 'valid' ? [row.outcome.responseMs] : []));
  const n = (test: (row: HeadScanRoundResult) => boolean) => rows.filter(test).length;
  const turned = (side: HeadScanSide) =>
    n(row => {
      const o = row.outcome;
      return (o.status === 'valid' || o.status === 'wrong_direction' || o.status === 'early') && o.direction === side;
    });
  return {
    version: HEAD_SCAN_VERSION,
    measurement: 'estimated_head_orientation_response',
    rounds: rows.length,
    correct: times.length,
    directionErrors: n(row => row.outcome.status === 'wrong_direction'),
    medianMs: times.length >= MIN_VALID ? trialMedian(times) : null,
    left: sideSummary(rows, 'left'),
    right: sideSummary(rows, 'right'),
    turnedLeft: turned('left'),
    turnedRight: turned('right'),
    falseStarts: n(row => (row.outcome.status === 'false_start' || row.outcome.status === 'early') && row.cause == null),
    missed: n(row => row.outcome.status === 'missed'),
    trackingInterruptions: n(
      row => row.outcome.status === 'tracking_lost' || row.outcome.status === 'frame_gap' || row.outcome.status === 'interrupted',
    ),
    unclear: n(row => row.outcome.status === 'low_confidence' && row.cause == null),
    torsoRotations: n(row => row.cause === 'torso_rotation'),
    bodyMoves: n(row => row.cause === 'body_moved'),
  };
}

export const headScanOutcomeLabel = (row: Pick<HeadScanRoundResult, 'outcome' | 'cause'>): string => {
  if (row.cause === 'torso_rotation') return 'Shoulders turned: keep them still';
  if (row.cause === 'body_moved') return 'Body moved: keep your feet and body still';
  const outcome = row.outcome;
  switch (outcome.status) {
    case 'valid':
      return `${outcome.responseMs} ms`;
    case 'false_start':
      return outcome.reason === 'moving_at_cue' ? 'Too early: head already turning' : 'Too early: turned before the cue';
    case 'early':
      return 'Too early: faster than a real response';
    case 'wrong_direction':
      return 'Wrong way';
    case 'missed':
      return 'Missed';
    case 'low_confidence':
      return 'Unclear turn';
    case 'tracking_lost':
      return 'Lost your head points';
    case 'frame_gap':
      return 'Camera paused';
    case 'interrupted':
      return 'Stopped';
  }
};

/** Cue size (share of the normal size) and how far toward the edge it sits, by difficulty level. */
export const HEAD_SCAN_CUE_LEVELS = [
  { scale: 1, edge: 0.18 },
  { scale: 0.7, edge: 0.08 },
  { scale: 0.45, edge: 0.03 },
] as const;

export const HEAD_SCAN_LABEL = 'Estimated head-orientation response training';
export const HEAD_SCAN_DISCLAIMER =
  'Experimental. Times run from the cue on screen to the first camera frame of your head turn, camera delay included. This does not measure eye gaze, peripheral vision, attention or thinking speed, and it is not a medical or clinical test.';
export const HEAD_SCAN_PRIVACY =
  'Nothing is recorded, saved or sent. Head and body points are read from each frame on this phone and dropped.';
