import type { BodyTrialRecord } from '../input/bodyReactionTrials';
import type { SportType } from '../config/sports';

export type GameState = 'start' | 'playing' | 'end' | 'stats' | 'coach';

export type CueIntensity = 'minimal' | 'standard' | 'guided';

/** How a round's cues reach the player: on screen, on screen plus a sound, or by sound alone. */
export type CueStyle = 'visual' | 'soundAndVisual' | 'soundOnly';
/** Crowd noise played under a round to train focus through distraction. */
export type CrowdNoiseLevel = 'off' | 'light' | 'loud';

export interface SoundTrainingSettings {
  cueStyle: CueStyle;
  crowdNoise: CrowdNoiseLevel;
}

/** How the player answers Swipe Strike cues: a finger swipe, or a body move seen by the camera. */
export type InputMethod = 'touch' | 'body';

/** Self-reported age group, asked on this device before any camera mode opens. */
export type AgeGroup = 'under13' | '13to17' | '18plus';

export interface BodyControlSettings {
  inputMethod: InputMethod;
  ageGroup: AgeGroup | null;
  sensitivity: 'low' | 'medium' | 'high';
}

export interface SessionOptions {
  lowStimulus?: boolean;
  includeRoutine?: boolean;
  cueIntensity?: CueIntensity;
  hapticsEnabled?: boolean;
  soundTraining?: SoundTrainingSettings;
  inputMethod?: InputMethod;
}

export type GameModeType =
  | 'reactionBenchmark'
  | 'quickTap'
  | 'multiTarget'
  | 'swipeStrike'
  | 'holdTrack'
  | 'sequenceMemory'
  | 'peripheralPulse'
  | 'calmFocus';

export type ModeAvailability = 'playable' | 'comingSoon';

export type PlayerPersona = 'athlete' | 'gamer';

export type AthleteGoal =
  | 'firstStepQuickness'
  | 'peripheralAwareness'
  | 'gameSpeedDecisions';

export type GamerGoal =
  | 'rawReaction'
  | 'flickResponse'
  | 'focusUnderPressure';

export type PlayerGoal = AthleteGoal | GamerGoal;

export interface FirstRunSelection {
  persona: PlayerPersona;
  goal: PlayerGoal;
}

export interface Target {
  id: string;
  x: number;
  y: number;
  type: 'monkey';
  cueLabel?: string;
  createdAt: number;
  duration: number;
  lifespan: number;
  swipeDirection?: 'left' | 'right' | 'up' | 'down';
  movement?: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
  };
  hold?: {
    requiredMs: number;
    breakRadiusPx: number;
  };
  stimulusVariant?: 'standard' | 'contrast' | 'peripheral' | 'calm';
}

export interface GenerateTargetsParams {
  screenSize: { width: number; height: number };
  existingTargets: Target[];
  currentTime?: number;
  maxTargets?: number;
  targetLifespan?: number;
}

export interface GameMode {
  name: string;
  description: string;
  generateTargets: (params: GenerateTargetsParams) => Target[];
  availability: ModeAvailability;
  /** 'benchmark' modes get distinct visual treatment and separate PB tracking. Defaults to 'drill'. */
  category?: 'drill' | 'benchmark';
  config: {
    maxTargets: number;
    targetInterval: number;
    targetLifespan: number;
    /** Override the default 60-second round duration for this mode. */
    roundSeconds?: number;
  };
}

/** Passed from Game to App when a round ends. */
export interface GameResult {
  score: number;
  misses: number;
  bestStreak: number;
  mode: GameModeType;
  modeName: string;
  sport?: SportType;
  /** Total decision attempts counted in-round (defaults to score + misses for legacy). */
  totalAttempts?: number;
  /** Misses caused by late responses (e.g. expired target, late swipe). */
  lateDecisions?: number;
  /** Captured streak runs used to derive consistency metrics. */
  streakRuns?: number[];
  /** Benchmark mode only: raw reaction times (ms) per successful hit. */
  reactionTimesMs?: number[];
  /** Benchmark mode only: median of reactionTimesMs, rounded to the nearest ms. */
  medianReactionTimeMs?: number;
  /** Benchmark mode only: composite 0–100 score combining accuracy (60%) and speed (40%). */
  benchmarkScore?: number;
  readinessMetrics?: ReadinessMetrics;
  /** Cue style the round actually used (after mode support was applied). Absent means visual. */
  cueStyle?: CueStyle;
  /** Crowd noise level the round actually used. Absent means off. */
  crowdNoise?: CrowdNoiseLevel;
  /** Body rounds (camera) keep their own personal bests. Absent means touch. */
  inputMethod?: InputMethod;
  /** Body Reaction Benchmark trials only: the camera-estimated round summary. */
  bodyTrial?: BodyTrialRecord;
}

// ---------- Persistent stats types ----------

export interface StoredRound {
  ts: number;
  /** Stable client-generated id for idempotent cloud insert (optional for legacy local data). */
  clientRoundId?: string;
  sport?: SportType;
  mode: GameModeType;
  modeName: string;
  score: number;
  misses: number;
  /** Pre-computed accuracy percentage (0–100). */
  accuracy: number;
  bestStreak: number;
  medianReactionTimeMs?: number;
  benchmarkScore?: number;
  readinessMetrics?: ReadinessMetrics;
  /** Extensible bag for future cloud sync metadata without schema churn. */
  meta?: {
    metricsVersion: number;
    runwayCompletionsCount?: number;
    sleepCorrelationState?: 'pending' | 'insufficient_data' | 'available';
    /** Sound-only rounds keep their own personal bests. Absent means visual. */
    cueStyle?: CueStyle;
    crowdNoise?: CrowdNoiseLevel;
    /** Body rounds keep their own personal bests. Absent means touch. */
    inputMethod?: InputMethod;
    /** Body Reaction Benchmark trials: kind and counts. Absent on touch and older body rounds. */
    bodyTrial?: BodyTrialRecord;
  };
}

export interface ModePersonalBests {
  score: number;
  accuracy: number;
  bestStreak: number;
  /** Benchmark only: best (lowest) median RT in ms. */
  medianReactionTimeMs?: number;
  /** Benchmark only: best composite score (higher is better). */
  benchmarkScore?: number;
}

export interface GameStats {
  version: number;
  rounds: StoredRound[];
  pbs: Partial<Record<GameModeType, ModePersonalBests>>;
}

export interface ReadinessMetrics {
  reactionTimeMs: {
    average: number | null;
    median: number | null;
  };
  reactionVariabilityMs: number | null;
  decisionAccuracyPct: number;
  missRatePct: number;
  lateDecisionRatePct: number;
  streakQualityPct: number;
  consistencyPct: number;
  handEyeCoordinationPct: number;
  visualFocusPct: number;
  neuralReadinessBand: 'recovery' | 'build' | 'prime' | 'elite';
  readinessScore: number;
  runwayCompletionsCount: number;
  sleepCheckInCorrelation: 'pending' | 'insufficient_data' | 'available';
}
