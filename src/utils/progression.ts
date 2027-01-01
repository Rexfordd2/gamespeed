import { bodyBestGroupKey } from '../input/bodyReactionTrials';
import { GameModeType, GameResult, GameStats, StoredRound } from '../types/game';
import { isBodyRound, isSoundOnlyRound } from './sessionStats';
import { MODE_ORDER, gameModes, isModePlayable } from './gameModes';
import { getExperienceName } from '../config/animalInstincts';
import { performanceColors } from '../config/designTokens';

const DAY_MS = 86_400_000;

type UnlockRule = {
  mode: GameModeType;
  requiredRounds: number;
  requiredAccuracy?: number;
  description: string;
};

export type ModeUnlockStatus = {
  mode: GameModeType;
  unlocked: boolean;
  requirement: string;
  progressLabel: string;
};

export type WeeklyChallenge = {
  title: string;
  subtitle: string;
  roundsDone: number;
  roundsTarget: number;
  modesDone: number;
  modesTarget: number;
  completed: boolean;
};

/** Where a round sits among the player's own saved rounds. Never a comparison with other people. */
export type PersonalRoundRank = {
  rank: number;
  total: number;
  /** "2nd of 5", or "First saved round" when there is nothing to compare with. */
  label: string;
  tone: string;
};

export type RoundProgressDelta = {
  scoreDelta: number;
  accuracyDelta: number;
  streakDelta: number;
  benchmarkDelta: number | null;
  medianRtDelta: number | null;
  newPb: boolean;
};

const UNLOCK_RULES: UnlockRule[] = [
  { mode: 'reactionBenchmark', requiredRounds: 0, description: 'Base readiness test' },
  { mode: 'quickTap', requiredRounds: 0, description: 'Core speed drill' },
  { mode: 'multiTarget', requiredRounds: 3, description: 'Unlock at 3 total sessions' },
  { mode: 'swipeStrike', requiredRounds: 6, description: 'Unlock at 6 total sessions' },
  { mode: 'holdTrack', requiredRounds: 9, description: 'Unlock at 9 total sessions' },
  {
    mode: 'sequenceMemory',
    requiredRounds: 12,
    requiredAccuracy: 70,
    description: 'Unlock at 12 sessions + 70% best accuracy',
  },
  {
    mode: 'peripheralPulse',
    requiredRounds: 15,
    requiredAccuracy: 72,
    description: 'Unlock at 15 sessions + 72% best accuracy',
  },
  {
    mode: 'calmFocus',
    requiredRounds: 18,
    requiredAccuracy: 74,
    description: 'Unlock at 18 sessions + 74% best accuracy',
  },
];

const startOfDay = (ts: number) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const getBestAccuracy = (stats: GameStats) =>
  MODE_ORDER.reduce((best, mode) => Math.max(best, stats.pbs[mode]?.accuracy ?? 0), 0);

const roundSignal = (round: StoredRound) =>
  (round.benchmarkScore ?? 0) * 0.8 +
  round.accuracy * 0.7 +
  round.score * 1.1 +
  round.bestStreak * 0.4 -
  (round.medianReactionTimeMs ?? 320) * 0.06;

export const getDailyStreak = (stats: GameStats, nowTs = Date.now()): number => {
  if (!stats.rounds.length) return 0;
  const uniqueDays = Array.from(new Set(stats.rounds.map(round => startOfDay(round.ts)))).sort(
    (a, b) => b - a,
  );
  const today = startOfDay(nowTs);
  if (uniqueDays[0] !== today && uniqueDays[0] !== today - DAY_MS) {
    return 0;
  }
  let streak = uniqueDays[0] === today ? 1 : 0;
  let cursor = uniqueDays[0] === today ? today - DAY_MS : today - DAY_MS;
  for (const day of uniqueDays.slice(uniqueDays[0] === today ? 1 : 0)) {
    if (day === cursor) {
      streak += 1;
      cursor -= DAY_MS;
    } else if (day < cursor) {
      break;
    }
  }
  return streak;
};

export const getWeeklyChallenge = (stats: GameStats, nowTs = Date.now()): WeeklyChallenge => {
  const now = new Date(nowTs);
  const day = now.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset);
  weekStart.setHours(0, 0, 0, 0);
  const weekStartTs = weekStart.getTime();
  const roundsThisWeek = stats.rounds.filter(round => round.ts >= weekStartTs);
  const uniqueModes = new Set(roundsThisWeek.map(round => round.mode));

  const roundsTarget = 12;
  const modesTarget = 3;
  const roundsDone = roundsThisWeek.length;
  const modesDone = uniqueModes.size;

  return {
    title: 'Weekly Challenge',
    subtitle: '12 sessions across 3 modes',
    roundsDone,
    roundsTarget,
    modesDone,
    modesTarget,
    completed: roundsDone >= roundsTarget && modesDone >= modesTarget,
  };
};

export const getModeUnlockStatuses = (stats: GameStats): ModeUnlockStatus[] => {
  const totalRounds = stats.rounds.length;
  const bestAccuracy = getBestAccuracy(stats);

  return UNLOCK_RULES.map(rule => {
    const roundsMet = totalRounds >= rule.requiredRounds;
    const accuracyMet = rule.requiredAccuracy === undefined || bestAccuracy >= rule.requiredAccuracy;
    const unlocked = roundsMet && accuracyMet;
    const progressParts = [`${Math.min(totalRounds, rule.requiredRounds)}/${rule.requiredRounds} sessions`];
    if (rule.requiredAccuracy !== undefined) {
      progressParts.push(`${Math.min(bestAccuracy, rule.requiredAccuracy)}%/${rule.requiredAccuracy}% accuracy`);
    }

    return {
      mode: rule.mode,
      unlocked,
      requirement: rule.description,
      progressLabel: unlocked ? 'Unlocked' : progressParts.join(' · '),
    };
  });
};

export const isModeUnlocked = (stats: GameStats, mode: GameModeType): boolean =>
  getModeUnlockStatuses(stats).find(status => status.mode === mode)?.unlocked ?? false;

const ordinal = (value: number): string => {
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;
  return `${value}${{ 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] ?? 'th'}`;
};

export const getPersonalRoundRank = (round: StoredRound, stats: GameStats): PersonalRoundRank => {
  // Compare like with like: touch with touch, sound-only with sound-only, and
  // body rounds only with the same body trial group.
  const group = (item: StoredRound) => {
    if (isBodyRound(item)) return bodyBestGroupKey(item);
    return isSoundOnlyRound(item) ? 'soundOnly' : 'touch';
  };
  const peers = stats.rounds.filter(item => item.mode === round.mode && group(item) === group(round));
  if (peers.length < 2) {
    return { rank: 1, total: 1, label: 'First saved round', tone: performanceColors.bioluminescent };
  }
  const signal = roundSignal(round);
  const rank = 1 + peers.filter(item => roundSignal(item) > signal).length;
  return {
    rank,
    total: peers.length,
    label: `${ordinal(rank)} of ${peers.length}`,
    tone: rank === 1 ? performanceColors.green : performanceColors.bioluminescent,
  };
};

const toShareDate = (ts: number) =>
  new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export const buildShareScoreCardText = ({
  round,
  personalRank,
  dailyStreak,
  newPb,
}: {
  round: StoredRound;
  personalRank: PersonalRoundRank;
  dailyStreak: number;
  newPb: boolean;
}) => {
  const headline = `${round.modeName} · ${round.score} hits · ${round.accuracy}% accuracy`;
  const lines = [
    `GameSpeed ${toShareDate(round.ts)}`,
    headline,
    personalRank.total > 1
      ? `${ordinal(personalRank.rank)} of my last ${personalRank.total} saved rounds in this mode`
      : 'First saved round in this mode',
    `Best streak: ${round.bestStreak}`,
    dailyStreak > 0 ? `Daily streak: ${dailyStreak} day${dailyStreak === 1 ? '' : 's'}` : 'Daily streak: started',
    newPb ? 'Result: new personal best' : 'Result: session complete',
    '#GameSpeed #ReactionTraining',
  ];
  return lines.join('\n');
};

export const getRoundProgressDelta = (
  result: GameResult,
  previousPb: GameStats['pbs'][GameModeType] | undefined,
): RoundProgressDelta => {
  const attempts = result.score + result.misses;
  const accuracy = attempts > 0 ? Math.round((result.score / attempts) * 100) : 0;

  const scoreDelta = result.score - (previousPb?.score ?? 0);
  const accuracyDelta = accuracy - (previousPb?.accuracy ?? 0);
  const streakDelta = result.bestStreak - (previousPb?.bestStreak ?? 0);
  const benchmarkDelta =
    result.benchmarkScore !== undefined ? result.benchmarkScore - (previousPb?.benchmarkScore ?? 0) : null;
  const medianRtDelta =
    result.medianReactionTimeMs !== undefined && previousPb?.medianReactionTimeMs !== undefined
      ? previousPb.medianReactionTimeMs - result.medianReactionTimeMs
      : null;

  return {
    scoreDelta,
    accuracyDelta,
    streakDelta,
    benchmarkDelta,
    medianRtDelta,
    newPb: scoreDelta > 0 || accuracyDelta > 0 || streakDelta > 0 || (benchmarkDelta ?? 0) > 0 || (medianRtDelta ?? 0) > 0,
  };
};

export const getTodayRounds = (stats: GameStats, nowTs = Date.now()): StoredRound[] => {
  const start = startOfDay(nowTs);
  return stats.rounds.filter(round => round.ts >= start);
};

export const getRecentHistory = (stats: GameStats, limit = 12): StoredRound[] =>
  [...stats.rounds].sort((a, b) => b.ts - a.ts).slice(0, limit);

export const getProgressDisciplineNote = (stats: GameStats) => {
  const rounds = stats.rounds.length;
  if (rounds >= 20) return 'High-volume phase: focus on precision under fatigue.';
  if (rounds >= 8) return 'Solid training cadence: keep quality above 70% accuracy.';
  if (rounds >= 1) return 'Foundation phase: consistency beats intensity.';
  return 'No sessions logged yet: run your first benchmark.';
};

export const getModeUnlockMap = (stats: GameStats): Partial<Record<GameModeType, ModeUnlockStatus>> =>
  getModeUnlockStatuses(stats).reduce((acc, item) => {
    acc[item.mode] = item;
    return acc;
  }, {} as Partial<Record<GameModeType, ModeUnlockStatus>>);

export const getModeLabel = (mode: GameModeType) => getExperienceName(mode);

export const getMechanicLabel = (mode: GameModeType) => gameModes[mode].name;

export type InstinctTier = 'TRAIL' | 'CANOPY' | 'HUNT' | 'PREDATOR' | 'APEX';

export const getInstinctTierFromUnlocks = (stats: GameStats): InstinctTier => {
  const unlocked = getModeUnlockStatuses(stats).filter(status => status.unlocked).length;
  if (unlocked >= 8) return 'APEX';
  if (unlocked >= 6) return 'PREDATOR';
  if (unlocked >= 4) return 'HUNT';
  if (unlocked >= 2) return 'CANOPY';
  return 'TRAIL';
};

export type PortraitStage = 'silhouette' | 'eyes' | 'partial' | 'full';

export const getPortraitStage = (stats: GameStats, mode: GameModeType): PortraitStage => {
  const unlock = getModeUnlockStatuses(stats).find(status => status.mode === mode);
  if (!unlock?.unlocked) return 'silhouette';
  const pb = stats.pbs[mode];
  if (!pb) return 'eyes';
  if ((pb.accuracy ?? 0) >= 85 || (pb.benchmarkScore ?? 0) >= 85) return 'full';
  if ((pb.accuracy ?? 0) >= 70) return 'partial';
  return 'eyes';
};

const portraitOpacityByStage: Record<PortraitStage, number> = {
  silhouette: 0.14,
  eyes: 0.24,
  partial: 0.34,
  full: 0.46,
};

export const getPortraitDepth = (stats: GameStats, mode: GameModeType): number =>
  portraitOpacityByStage[getPortraitStage(stats, mode)];

/** Recommend an instinct only when enough PBs exist to compare modes. */
export const getTodaysInstinct = (
  stats: GameStats,
): { mode: GameModeType; reason: string } | null => {
  const unlockedWithPb = getModeUnlockStatuses(stats)
    .filter(status => status.unlocked && stats.pbs[status.mode] && isModePlayable(status.mode))
    .map(status => status.mode);

  if (unlockedWithPb.length < 2) {
    return null;
  }

  const ranked = [...unlockedWithPb].sort((a, b) => {
    const pbA = stats.pbs[a]!;
    const pbB = stats.pbs[b]!;
    const scoreA = (pbA.accuracy ?? 0) * 0.6 + (pbA.benchmarkScore ?? pbA.score ?? 0) * 0.4;
    const scoreB = (pbB.accuracy ?? 0) * 0.6 + (pbB.benchmarkScore ?? pbB.score ?? 0) * 0.4;
    return scoreA - scoreB;
  });

  const mode = ranked[0];
  return {
    mode,
    reason: `Lowest readiness sample among ${unlockedWithPb.length} tracked instincts.`,
  };
};

export const getLatestBenchmarkRound = (stats: GameStats): StoredRound | null => {
  const benchmarks = stats.rounds
    .filter(round => round.mode === 'reactionBenchmark' && round.meta?.inputMethod !== 'body')
    .sort((a, b) => b.ts - a.ts);
  return benchmarks[0] ?? null;
};

export const getLatestGameSpeedScore = (stats: GameStats): number | null => {
  const recent = getRecentHistory(stats, 1)[0];
  if (!recent) return null;
  if (typeof recent.benchmarkScore === 'number') return recent.benchmarkScore;
  return recent.accuracy ?? null;
};

export const getStrongestPersonalBest = (
  stats: GameStats,
): { mode: GameModeType; score: number; accuracy: number } | null => {
  const entries = (Object.keys(stats.pbs) as GameModeType[])
    .map(mode => {
      const pb = stats.pbs[mode];
      if (!pb) return null;
      return {
        mode,
        score: pb.score,
        accuracy: pb.accuracy,
      };
    })
    .filter((entry): entry is { mode: GameModeType; score: number; accuracy: number } => !!entry);

  if (!entries.length) return null;
  return entries.sort((a, b) => b.accuracy - a.accuracy || b.score - a.score)[0];
};
