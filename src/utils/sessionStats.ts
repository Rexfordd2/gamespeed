import { DEFAULT_SPORT, isSportType } from '../config/sports';
import { GameResult, GameStats, StoredRound, GameModeType } from '../types/game';
import { isCrowdNoiseLevel, isCueStyle } from './soundCues';
import { loadRunwayAnalytics } from './runwayStats';
import { loadSleepCheckIns } from './sleepCheckIn';
import { deriveReadinessMetrics } from './readinessMetrics';
import { bodyBestGroupKey, bodyBestGroupLabel, normalizeBodyTrialRecord } from '../input/bodyReactionTrials';

const STORAGE_KEY = 'gamespeed_stats_v1';
const MAX_ROUNDS_PER_MODE = 20;
const CURRENT_VERSION = 2;
let activeStorageOwner: string | null = null;

const GAME_MODE_TYPES: GameModeType[] = [
  'reactionBenchmark',
  'quickTap',
  'multiTarget',
  'swipeStrike',
  'holdTrack',
  'sequenceMemory',
  'peripheralPulse',
  'calmFocus',
];

const isGameModeType = (value: unknown): value is GameModeType =>
  typeof value === 'string' && GAME_MODE_TYPES.includes(value as GameModeType);

const getStorageKey = (owner = activeStorageOwner): string =>
  owner ? `${STORAGE_KEY}:user:${owner}` : STORAGE_KEY;

export const setStatsStorageOwner = (userId: string | null): void => {
  activeStorageOwner = userId;
};

export const emptyStats = (): GameStats => ({
  version: CURRENT_VERSION,
  rounds: [],
  pbs: {},
});

const toNumberOr = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const normalizeRound = (rawRound: unknown): StoredRound | null => {
  if (typeof rawRound !== 'object' || rawRound === null) return null;
  const value = rawRound as Partial<StoredRound>;
  if (!isGameModeType(value.mode)) return null;

  const score = toNumberOr(value.score, 0);
  const misses = toNumberOr(value.misses, 0);
  const totalAttempts = score + misses;
  const accuracy =
    typeof value.accuracy === 'number' && Number.isFinite(value.accuracy)
      ? Math.max(0, Math.min(100, Math.round(value.accuracy)))
      : totalAttempts > 0
        ? Math.round((score / totalAttempts) * 100)
        : 0;

  const readinessMetrics =
    value.readinessMetrics ??
    deriveReadinessMetrics({
      score,
      misses,
      totalAttempts,
      reactionTimesMs:
        value.medianReactionTimeMs !== undefined ? [value.medianReactionTimeMs] : undefined,
      streakRuns: [toNumberOr(value.bestStreak, 0)],
      runwayCompletionsCount: value.meta?.runwayCompletionsCount ?? 0,
      sleepCheckInCorrelation: value.meta?.sleepCorrelationState ?? 'pending',
    });

  const storedCueStyle: unknown = value.meta?.cueStyle;
  const storedCrowdNoise: unknown = value.meta?.crowdNoise;
  const storedInputMethod: unknown = value.meta?.inputMethod;
  const storedBodyTrial = storedInputMethod === 'body' ? normalizeBodyTrialRecord(value.meta?.bodyTrial) : null;

  return {
    ts: toNumberOr(value.ts, Date.now()),
    clientRoundId: typeof value.clientRoundId === 'string' ? value.clientRoundId : undefined,
    sport: value.sport && isSportType(value.sport) ? value.sport : DEFAULT_SPORT,
    mode: value.mode,
    modeName: typeof value.modeName === 'string' ? value.modeName : 'Unknown mode',
    score,
    misses,
    accuracy,
    bestStreak: toNumberOr(value.bestStreak, 0),
    medianReactionTimeMs:
      typeof value.medianReactionTimeMs === 'number' ? value.medianReactionTimeMs : undefined,
    benchmarkScore:
      typeof value.benchmarkScore === 'number' ? value.benchmarkScore : undefined,
    readinessMetrics,
    meta: {
      metricsVersion: value.meta?.metricsVersion ?? 1,
      runwayCompletionsCount:
        value.meta?.runwayCompletionsCount ?? readinessMetrics.runwayCompletionsCount,
      sleepCorrelationState:
        value.meta?.sleepCorrelationState ?? readinessMetrics.sleepCheckInCorrelation,
      ...(isCueStyle(storedCueStyle) && storedCueStyle !== 'visual' ? { cueStyle: storedCueStyle } : {}),
      ...(isCrowdNoiseLevel(storedCrowdNoise) && storedCrowdNoise !== 'off'
        ? { crowdNoise: storedCrowdNoise }
        : {}),
      ...(storedInputMethod === 'body' ? { inputMethod: 'body' as const } : {}),
      ...(storedBodyTrial ? { bodyTrial: storedBodyTrial } : {}),
    },
  };
};

const normalizeStats = (rawStats: unknown): GameStats | null => {
  if (typeof rawStats !== 'object' || rawStats === null) return null;
  const value = rawStats as Partial<GameStats>;
  const roundsSource = Array.isArray(value.rounds) ? value.rounds : [];
  const rounds = roundsSource
    .map(round => normalizeRound(round))
    .filter((round): round is StoredRound => round !== null);
  const pbs = typeof value.pbs === 'object' && value.pbs !== null ? value.pbs : {};

  return {
    version: CURRENT_VERSION,
    rounds,
    pbs,
  };
};

const readStatsFromKey = (key: string): GameStats => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyStats();
    const parsed = JSON.parse(raw) as unknown;
    return normalizeStats(parsed) ?? emptyStats();
  } catch {
    return emptyStats();
  }
};

export const loadStats = (): GameStats => readStatsFromKey(getStorageKey());

const saveStats = (stats: GameStats): void => {
  try {
    localStorage.setItem(getStorageKey(), JSON.stringify(stats));
  } catch {
    // Storage quota exceeded or private-mode restriction; fail silently.
  }
};

interface RecordRoundOptions {
  clientRoundId?: string;
  ts?: number;
}

const trimRounds = (rounds: StoredRound[]): StoredRound[] => {
  const countByMode: Partial<Record<GameModeType, number>> = {};
  const trimmed: StoredRound[] = [];
  const sorted = [...rounds].sort((a, b) => a.ts - b.ts);

  for (let i = sorted.length - 1; i >= 0; i--) {
    const round = sorted[i];
    const count = countByMode[round.mode] ?? 0;
    if (count < MAX_ROUNDS_PER_MODE) {
      trimmed.unshift(round);
      countByMode[round.mode] = count + 1;
    }
  }

  return trimmed;
};

/** Body rounds (camera control) measure a whole-body move, not a finger, so they rank apart. */
export const isBodyRound = (round: Pick<StoredRound, 'meta'>): boolean =>
  round.meta?.inputMethod === 'body';

/** Sound-only rounds measure a different thing (reacting to a call, not a sight), so they rank apart. */
export const isSoundOnlyRound = (round: Pick<StoredRound, 'meta'>): boolean =>
  !isBodyRound(round) && round.meta?.cueStyle === 'soundOnly';

const buildPersonalBestsFrom = (rounds: StoredRound[]): GameStats['pbs'] => {
  const pbs: GameStats['pbs'] = {};
  for (const round of rounds) {
    const previous = pbs[round.mode];
    pbs[round.mode] = {
      score: Math.max(round.score, previous?.score ?? 0),
      accuracy: Math.max(round.accuracy, previous?.accuracy ?? 0),
      bestStreak: Math.max(round.bestStreak, previous?.bestStreak ?? 0),
      medianReactionTimeMs:
        round.medianReactionTimeMs !== undefined
          ? previous?.medianReactionTimeMs !== undefined
            ? Math.min(round.medianReactionTimeMs, previous.medianReactionTimeMs)
            : round.medianReactionTimeMs
          : previous?.medianReactionTimeMs,
      benchmarkScore:
        round.benchmarkScore !== undefined
          ? Math.max(round.benchmarkScore, previous?.benchmarkScore ?? 0)
          : previous?.benchmarkScore,
    };
  }
  return pbs;
};

const buildPersonalBests = (rounds: StoredRound[]): GameStats['pbs'] =>
  buildPersonalBestsFrom(rounds.filter(round => !isSoundOnlyRound(round) && !isBodyRound(round)));

/**
 * Personal bests from body rounds, kept apart from touch bests. With a group key
 * (see bodyBestGroupKey) only rounds of the same trial kind and cue style count.
 */
export const getBodyPersonalBests = (stats: GameStats, groupKey?: string): GameStats['pbs'] =>
  buildPersonalBestsFrom(
    stats.rounds.filter(round => isBodyRound(round) && (groupKey === undefined || bodyBestGroupKey(round) === groupKey)),
  );

export type BodyBestGroup = {
  key: string;
  label: string;
  rounds: number;
  /** Lowest camera-estimated median across the group's rounds. */
  bestMedianMs: number | null;
  /** Fastest single valid response across the group's rounds (trial rounds only). */
  bestSingleMs: number | null;
};

/** Body Reaction Benchmark bests, one per trial kind and cue style. */
export const getBodyBestGroups = (stats: GameStats): BodyBestGroup[] => {
  const groups = new Map<string, BodyBestGroup>();
  for (const round of stats.rounds) {
    if (!isBodyRound(round) || round.mode !== 'reactionBenchmark') continue;
    const key = bodyBestGroupKey(round);
    const group = groups.get(key) ?? { key, label: bodyBestGroupLabel(key), rounds: 0, bestMedianMs: null, bestSingleMs: null };
    group.rounds += 1;
    if (round.medianReactionTimeMs !== undefined) {
      group.bestMedianMs = group.bestMedianMs === null ? round.medianReactionTimeMs : Math.min(group.bestMedianMs, round.medianReactionTimeMs);
    }
    const single = round.meta?.bodyTrial?.bestMs ?? null;
    if (single !== null) group.bestSingleMs = group.bestSingleMs === null ? single : Math.min(group.bestSingleMs, single);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
};

/** Personal bests from sound-only rounds, kept apart from the main bests. */
export const getSoundOnlyPersonalBests = (stats: GameStats): GameStats['pbs'] =>
  buildPersonalBestsFrom(stats.rounds.filter(round => isSoundOnlyRound(round)));

/** The personal best a finished round should be compared with. */
export const getComparablePersonalBest = (stats: GameStats, result: GameResult) =>
  result.inputMethod === 'body'
    ? getBodyPersonalBests(
        stats,
        bodyBestGroupKey({ mode: result.mode, meta: { cueStyle: result.cueStyle, bodyTrial: result.bodyTrial } }),
      )[result.mode]
    : result.cueStyle === 'soundOnly'
      ? getSoundOnlyPersonalBests(stats)[result.mode]
      : stats.pbs[result.mode];

const roundDedupKey = (round: StoredRound): string =>
  round.clientRoundId ??
  [round.ts, round.mode, round.score, round.misses, round.bestStreak].join(':');

export const mergeStoredRounds = (incomingRounds: StoredRound[]): GameStats => {
  const local = loadStats();
  const mergedByKey = new Map<string, StoredRound>();

  [...local.rounds, ...incomingRounds]
    .map(round => normalizeRound(round))
    .filter((round): round is StoredRound => round !== null)
    .forEach(round => {
      mergedByKey.set(roundDedupKey(round), round);
    });

  const rounds = trimRounds([...mergedByKey.values()]);
  const nextStats: GameStats = {
    version: CURRENT_VERSION,
    rounds,
    pbs: buildPersonalBests(rounds),
  };
  saveStats(nextStats);
  return nextStats;
};

export const adoptAnonymousStatsForUser = (userId: string): GameStats => {
  const anonymousStats = readStatsFromKey(STORAGE_KEY);
  activeStorageOwner = userId;
  const userStats = loadStats();

  if (anonymousStats.rounds.length === 0) {
    return userStats;
  }

  const merged = mergeStoredRounds(anonymousStats.rounds);
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
  return merged;
};

export const recordRound = (result: GameResult, options?: RecordRoundOptions): StoredRound => {
  const stats = loadStats();
  const totalAttempts = Math.max(
    result.score + result.misses,
    result.totalAttempts ?? result.score + result.misses,
  );
  const accuracy = totalAttempts > 0 ? Math.round((result.score / totalAttempts) * 100) : 0;
  const runwayCompletionsCount = loadRunwayAnalytics().completions.length;
  const sleepCheckInsCount = loadSleepCheckIns().checkIns.length;
  const readinessMetrics =
    result.readinessMetrics ??
    deriveReadinessMetrics({
      score: result.score,
      misses: result.misses,
      totalAttempts,
      lateDecisions: result.lateDecisions,
      reactionTimesMs: result.reactionTimesMs,
      streakRuns: result.streakRuns ?? [result.bestStreak],
      runwayCompletionsCount,
      sleepCheckInCorrelation: sleepCheckInsCount < 3 ? 'insufficient_data' : 'pending',
    });

  const round: StoredRound = {
    ts: options?.ts ?? Date.now(),
    clientRoundId: options?.clientRoundId,
    sport: result.sport ?? DEFAULT_SPORT,
    mode: result.mode,
    modeName: result.modeName,
    score: result.score,
    misses: result.misses,
    accuracy,
    bestStreak: result.bestStreak,
    medianReactionTimeMs: result.medianReactionTimeMs,
    benchmarkScore: result.benchmarkScore,
    readinessMetrics,
    meta: {
      metricsVersion: 1,
      runwayCompletionsCount,
      sleepCorrelationState: readinessMetrics.sleepCheckInCorrelation,
      ...(result.cueStyle && result.cueStyle !== 'visual' ? { cueStyle: result.cueStyle } : {}),
      ...(result.crowdNoise && result.crowdNoise !== 'off' ? { crowdNoise: result.crowdNoise } : {}),
      ...(result.inputMethod === 'body' ? { inputMethod: 'body' as const } : {}),
      ...(result.inputMethod === 'body' && result.bodyTrial ? { bodyTrial: result.bodyTrial } : {}),
    },
  };

  const rounds = trimRounds([...stats.rounds, round]);
  saveStats({
    version: CURRENT_VERSION,
    rounds,
    pbs: buildPersonalBests(rounds),
  });

  return round;
};

export const clearStats = (): void => {
  try {
    localStorage.removeItem(getStorageKey());
  } catch {
    // ignore
  }
};

export const getTodayRoundsCount = (stats: GameStats): number => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return stats.rounds.filter(r => r.ts >= today.getTime()).length;
};
