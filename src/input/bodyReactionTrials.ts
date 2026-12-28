import type { CueStyle, GameResult } from '../types/game';
import type { MovementEngineState, MovementEventV2 } from './movementEngine';
import type { ReactionSessionFrame, ReactionSessionRound } from './reactionSession';
import {
  REACTION_TRIAL_RULES_VERSION,
  summarizeTrials,
  type TrialDirection,
  type TrialKind,
  type TrialOutcome,
  type TrialRules,
  type TrialSummary,
} from './reactionTrial';

/**
 * Body Reaction Benchmark trials: the Reaction Benchmark played with whole-body
 * moves, timed by the shared reaction-trial judge (see docs/camera/
 * body-reaction-trials.md). Simple trials accept any move; choice trials ask for
 * step left, step right or jump.
 *
 * Every time here is a camera-estimated response time, kept apart from touch.
 */

export const BODY_TRIAL_VERSION = 'body-trial-v1';
export const BODY_TRIAL_ROUND_COUNT = 8;
/** Same window the existing body Reaction Benchmark gives each target. */
export const BODY_TRIAL_WINDOW_MS = 1800;
/** Moves faster than this after the cue count as guesses; a game rule, not a human limit. */
export const BODY_TRIAL_FLOOR_MS = 180;
export const BODY_TRIAL_MIN_CONFIDENCE = 0.5;
export const BODY_TRIAL_MAX_FRAME_GAP_MS = 250;
export const BODY_TRIAL_HOLD_MS = 1200;
export const BODY_TRIAL_MIN_DELAY_MS = 1500;
export const BODY_TRIAL_MAX_DELAY_MS = 4000;

export const BODY_TRIAL_RULES: TrialRules = {
  windowMs: BODY_TRIAL_WINDOW_MS,
  floorMs: BODY_TRIAL_FLOOR_MS,
  minConfidence: BODY_TRIAL_MIN_CONFIDENCE,
  maxFrameGapMs: BODY_TRIAL_MAX_FRAME_GAP_MS,
};

export const BODY_TRIAL_CHOICE_CUES: readonly TrialDirection[] = ['left', 'right', 'up'];

export const BODY_TRIAL_KIND_NAMES: Record<TrialKind, string> = {
  simple: 'Simple: move any way on the cue',
  choice: 'Choice: step left, step right or jump, as shown',
};

/** Random rounds: a 1.5 to 4 s wait each, and in choice trials never the same cue twice in a row. */
export const buildBodyTrialRounds = (
  kind: TrialKind,
  random: () => number = Math.random,
  count = BODY_TRIAL_ROUND_COUNT,
): ReactionSessionRound[] => {
  const rounds: ReactionSessionRound[] = [];
  let previous: TrialDirection | null = null;
  for (let i = 0; i < count; i += 1) {
    const delayMs = Math.round(
      BODY_TRIAL_MIN_DELAY_MS + random() * (BODY_TRIAL_MAX_DELAY_MS - BODY_TRIAL_MIN_DELAY_MS),
    );
    let cue: TrialDirection = 'up';
    if (kind === 'choice') {
      const options = BODY_TRIAL_CHOICE_CUES.filter(direction => direction !== previous);
      cue = options[Math.min(options.length - 1, Math.floor(random() * options.length))]!;
      previous = cue;
    }
    rounds.push({ cue, delayMs });
  }
  return rounds;
};

/** Every cue style works with body trials: sound-only choice cues use the direction tones. */
export const resolveBodyTrialCueStyle = (requested: CueStyle | undefined): CueStyle => requested ?? 'visual';

export const bodyTrialShowsPicture = (cueStyle: CueStyle) => cueStyle !== 'soundOnly';
export const bodyTrialPlaysSound = (cueStyle: CueStyle) => cueStyle !== 'visual';

export const isNeutralBody = (state: Pick<MovementEngineState, 'lane' | 'jump' | 'squat'>) =>
  state.lane === 0 && !state.jump && !state.squat;

/** One tracker read, in the shape the shared round flow takes. */
export const toSessionFrame = (input: {
  nowMs: number;
  mediaTimeS: number | null;
  state: MovementEngineState;
  event: MovementEventV2 | null;
}): ReactionSessionFrame => ({
  nowMs: input.nowMs,
  mediaTimeS: input.mediaTimeS,
  detected: true,
  ready: input.state.status === 'ready',
  neutral: isNeutralBody(input.state),
  trackingQuality: input.state.trackingQuality,
  event: input.event
    ? {
        direction: input.event.direction,
        startedAtMs: input.event.startedAtMs,
        confidence: input.event.confidence,
      }
    : null,
});

/** What a body round keeps with its stored result (local stats and the synced meta field). */
export type BodyTrialRecord = {
  version: typeof BODY_TRIAL_VERSION;
  trialRulesVersion: typeof REACTION_TRIAL_RULES_VERSION;
  kind: TrialKind;
  measurement: 'camera_estimated';
  trials: number;
  valid: number;
  invalid: number;
  bestMs: number | null;
  consistencyMs: number | null;
  falseStarts: number;
  wrongDirections: number;
  missed: number;
  lowConfidence: number;
  trackingInterruptions: number;
  directionAccuracyPct: number | null;
};

const finiteOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const count = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;

/** Reads a stored record back, or null when it is not one (older body rounds have none). */
export const normalizeBodyTrialRecord = (raw: unknown): BodyTrialRecord | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Partial<BodyTrialRecord>;
  if (value.version !== BODY_TRIAL_VERSION) return null;
  if (value.kind !== 'simple' && value.kind !== 'choice') return null;
  return {
    version: BODY_TRIAL_VERSION,
    trialRulesVersion: REACTION_TRIAL_RULES_VERSION,
    kind: value.kind,
    measurement: 'camera_estimated',
    trials: count(value.trials),
    valid: count(value.valid),
    invalid: count(value.invalid),
    bestMs: finiteOrNull(value.bestMs),
    consistencyMs: finiteOrNull(value.consistencyMs),
    falseStarts: count(value.falseStarts),
    wrongDirections: count(value.wrongDirections),
    missed: count(value.missed),
    lowConfidence: count(value.lowConfidence),
    trackingInterruptions: count(value.trackingInterruptions),
    directionAccuracyPct: value.kind === 'choice' ? finiteOrNull(value.directionAccuracyPct) : null,
  };
};

const toRecord = (kind: TrialKind, summary: TrialSummary): BodyTrialRecord => ({
  version: BODY_TRIAL_VERSION,
  trialRulesVersion: REACTION_TRIAL_RULES_VERSION,
  kind,
  measurement: 'camera_estimated',
  trials: summary.trials,
  valid: summary.valid,
  invalid: summary.invalid,
  bestMs: summary.bestMs,
  consistencyMs: summary.consistencyMs,
  falseStarts: summary.falseStarts,
  wrongDirections: summary.wrongDirections,
  missed: summary.missed,
  lowConfidence: summary.lowConfidence,
  trackingInterruptions: summary.trackingInterruptions,
  directionAccuracyPct: summary.directionAccuracyPct,
});

const longestValidRun = (outcomes: readonly TrialOutcome[]) => {
  let best = 0;
  let run = 0;
  for (const outcome of outcomes) {
    run = outcome.status === 'valid' ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
};

/**
 * The finished body benchmark as a GameResult, so it goes through the usual
 * history, sync and end screen. It has no benchmark score: the touch composite
 * score is not used for camera estimates. The median is only set with at least
 * three valid rounds.
 */
export const buildBodyTrialResult = (input: {
  kind: TrialKind;
  cueStyle: CueStyle;
  outcomes: readonly TrialOutcome[];
  modeName: string;
  sport?: GameResult['sport'];
}): GameResult => {
  const summary = summarizeTrials(input.outcomes, input.kind);
  const reactionTimesMs = input.outcomes.flatMap(outcome =>
    outcome.status === 'valid' ? [outcome.responseMs] : [],
  );
  return {
    score: summary.valid,
    misses: summary.invalid,
    bestStreak: longestValidRun(input.outcomes),
    mode: 'reactionBenchmark',
    modeName: input.modeName,
    sport: input.sport,
    totalAttempts: summary.trials,
    lateDecisions: summary.missed,
    reactionTimesMs,
    medianReactionTimeMs: summary.medianMs ?? undefined,
    ...(input.cueStyle !== 'visual' ? { cueStyle: input.cueStyle } : {}),
    inputMethod: 'body',
    bodyTrial: toRecord(input.kind, summary),
  };
};

/**
 * Body bests are grouped so like is only compared with like: simple and choice,
 * and each cue style, apart. Body rounds from before these trials (any move was
 * a hit, timed differently) form their own "legacy" group.
 */
export const bodyBestGroupKey = (round: {
  mode: string;
  meta?: { cueStyle?: CueStyle; bodyTrial?: Pick<BodyTrialRecord, 'kind'> | null };
}) => `${round.mode}|${round.meta?.bodyTrial?.kind ?? 'legacy'}|${round.meta?.cueStyle ?? 'visual'}`;

const CUE_STYLE_NAMES: Record<CueStyle, string> = {
  visual: 'Visual',
  soundAndVisual: 'Sound + visual',
  soundOnly: 'Sound only',
};

export const bodyBestGroupLabel = (key: string) => {
  const [, kind, cueStyle] = key.split('|');
  const kindName = kind === 'simple' ? 'Simple' : kind === 'choice' ? 'Choice' : 'Earlier body rounds';
  return `${kindName} · ${CUE_STYLE_NAMES[cueStyle as CueStyle] ?? cueStyle}`;
};

export const BODY_TRIAL_MEASUREMENT_LABEL = 'Camera-estimated response time';
export const BODY_TRIAL_MEASUREMENT_SOURCE = 'Phone camera body tracking, read on this phone';
export const BODY_TRIAL_DISCLAIMER =
  'Measured from the cue on screen to the first camera frame of your move. Includes camera delay. Not a laboratory reaction time.';
