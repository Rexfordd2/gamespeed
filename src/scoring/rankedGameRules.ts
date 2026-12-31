/**
 * Proposed ranked rules for GameSpeed's camera drills (ranked-design-v1).
 *
 * DESIGN ONLY: nothing in production imports this file, every rule is
 * design_only, and GameSpeed has no server path yet, so none of this can
 * rank anything. Production scoring and the user_rounds history are
 * unchanged. See docs/scoring/ranked-camera-competition.md, section 5.
 */
import {
  BODY_TRIAL_FLOOR_MS,
  BODY_TRIAL_ROUND_COUNT,
  BODY_TRIAL_VERSION,
  BODY_TRIAL_WINDOW_MS,
  buildBodyTrialRounds,
} from '../input/bodyReactionTrials';
import { HEAD_SCAN_ROUND_COUNT, HEAD_SCAN_VERSION } from '../input/headScanCheck';
import { sanitizeTrialOutcome, summarizeTrials, type TrialKind, type TrialOutcome } from '../input/reactionTrial';
import type { CueStyle } from '../types/game';
import type {
  CompetitionPool,
  CueModality,
  GameEvent,
  RankedGameRules,
  Reconstruction,
} from './rankedCompetition';

/**
 * Today the cue waits come from Math.random on the phone, so a server cannot
 * rebuild them. A ranked version needs the server to hand out the seed; this
 * is the deterministic generator it would use. Not used by the live drill.
 */
export function proposedSeededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cueModalityFor(cueStyle: CueStyle): CueModality {
  if (cueStyle === 'soundOnly') return 'audio';
  if (cueStyle === 'soundAndVisual') return 'visual_audio';
  return 'visual';
}

/**
 * Score: median camera-estimated response time of valid rounds, in ms.
 * Lower is better. Needs at least three valid rounds, as today.
 */
export function reconstructBodyReaction(
  seed: string,
  events: readonly GameEvent[],
  kind: TrialKind,
): Reconstruction {
  if (events.length !== BODY_TRIAL_ROUND_COUNT) return { ok: false, reason: 'round_count' };
  const rounds = buildBodyTrialRounds(kind, proposedSeededRandom(`${BODY_TRIAL_VERSION}:${seed}`));
  const outcomes: TrialOutcome[] = [];
  let earliestMs = 0;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i]!;
    if (event.kind !== 'trial' || event.index !== i) return { ok: false, reason: 'event_sequence' };
    const outcome = sanitizeTrialOutcome(event.payload);
    if (!outcome) return { ok: false, reason: 'bad_outcome' };
    const round = rounds[i]!;
    earliestMs += round.delayMs;
    if (outcome.status === 'valid') {
      if (kind === 'choice' && outcome.direction !== round.cue) return { ok: false, reason: 'bad_round' };
      if (outcome.responseMs < BODY_TRIAL_FLOOR_MS || outcome.responseMs > BODY_TRIAL_WINDOW_MS) {
        return { ok: false, reason: 'bad_round' };
      }
      earliestMs += outcome.responseMs;
    }
    // The phone cannot report a round before its cue could have shown.
    if (event.t < earliestMs) return { ok: false, reason: 'too_fast' };
    outcomes.push(outcome);
  }
  const summary = summarizeTrials(outcomes, kind);
  if (summary.medianMs == null) return { ok: false, reason: 'too_few_valid_rounds' };
  return { ok: true, score: summary.medianMs, durationMs: events[events.length - 1]!.t, eventsUsed: events.length };
}

export function bodyReactionRankedRules(kind: TrialKind): RankedGameRules {
  return {
    gameSlug: 'reactionBenchmark',
    gameBuild: BODY_TRIAL_VERSION,
    rulesetId: `body-reaction/r1-${kind}`,
    scoringVersion: 'median-ms-v1',
    allowedInputs: ['body_camera'],
    minDurationMs: 5_000,
    maxDurationMs: 90_000,
    maxEvents: BODY_TRIAL_ROUND_COUNT,
    maxTrackingLossShare: null,
    status: 'design_only',
    reconstruct: (seed, events) => reconstructBodyReaction(seed, events, kind),
  };
}

export function bodyReactionPool(kind: TrialKind, cueStyle: CueStyle = 'visual'): CompetitionPool {
  return {
    gameSlug: 'reactionBenchmark',
    gameBuild: BODY_TRIAL_VERSION,
    rulesetId: `body-reaction/r1-${kind}`,
    scoringVersion: 'median-ms-v1',
    measurementClass: 'camera_estimated',
    inputMethod: 'body_camera',
    difficulty: 'standard',
    cueModality: cueModalityFor(cueStyle),
    movementSet: kind === 'choice' ? 'step-left-right-jump' : 'any-move',
    extra: { rounds: BODY_TRIAL_ROUND_COUNT, trial: kind },
  };
}

/** Touch Reaction Benchmark in the same vocabulary, for separation tests. */
export function touchBenchmarkPool(): CompetitionPool {
  return {
    gameSlug: 'reactionBenchmark',
    gameBuild: 'benchmark-v1',
    rulesetId: 'benchmark/r1',
    scoringVersion: 'benchmark-score-v1',
    measurementClass: 'local_device',
    inputMethod: 'touch',
    difficulty: 'standard',
    cueModality: 'visual',
    movementSet: 'tap',
  };
}

/** Recommended not to rank until phone evidence exists (design section 5). */
export const SCAN_CHECK_RANKED_RULES: RankedGameRules = {
  gameSlug: 'peripheralPulse',
  gameBuild: HEAD_SCAN_VERSION,
  rulesetId: 'scan-check/r1',
  scoringVersion: 'scan-accuracy-v1',
  allowedInputs: ['head_camera'],
  minDurationMs: 5_000,
  maxDurationMs: 120_000,
  maxEvents: HEAD_SCAN_ROUND_COUNT,
  maxTrackingLossShare: null,
  status: 'design_only',
  reconstruct: () => ({ ok: false, reason: 'not_specified' }),
};

export function scanCheckPool(): CompetitionPool {
  return {
    gameSlug: 'peripheralPulse',
    gameBuild: HEAD_SCAN_VERSION,
    rulesetId: 'scan-check/r1',
    scoringVersion: 'scan-accuracy-v1',
    measurementClass: 'camera_estimated',
    inputMethod: 'head_camera',
    difficulty: 'standard',
    cueModality: 'visual',
    movementSet: 'head-left-right',
    extra: { rounds: HEAD_SCAN_ROUND_COUNT },
  };
}

/** Needs a server-seeded target sequence first. */
export const BODY_SWIPE_STRIKE_RANKED_RULES: RankedGameRules = {
  gameSlug: 'swipeStrike',
  gameBuild: 'body-swipe-v1',
  rulesetId: 'body-swipe-strike/r1',
  scoringVersion: 'swipe-hits-v1',
  allowedInputs: ['body_camera'],
  minDurationMs: 5_000,
  maxDurationMs: 120_000,
  maxEvents: 400,
  maxTrackingLossShare: null,
  status: 'design_only',
  reconstruct: () => ({ ok: false, reason: 'not_specified' }),
};

export function bodySwipeStrikePool(): CompetitionPool {
  return {
    gameSlug: 'swipeStrike',
    gameBuild: 'body-swipe-v1',
    rulesetId: 'body-swipe-strike/r1',
    scoringVersion: 'swipe-hits-v1',
    measurementClass: 'camera_estimated',
    inputMethod: 'body_camera',
    difficulty: 'standard',
    cueModality: 'visual',
    movementSet: 'lane-jump-squat',
  };
}

export function touchSwipeStrikePool(): CompetitionPool {
  return {
    ...bodySwipeStrikePool(),
    gameBuild: 'swipe-v1',
    rulesetId: 'swipe-strike/r1',
    measurementClass: 'local_device',
    inputMethod: 'touch',
    movementSet: 'swipe',
  };
}

export const GAMESPEED_RANKED_RULES: readonly RankedGameRules[] = [
  bodyReactionRankedRules('simple'),
  bodyReactionRankedRules('choice'),
  SCAN_CHECK_RANKED_RULES,
  BODY_SWIPE_STRIKE_RANKED_RULES,
];
