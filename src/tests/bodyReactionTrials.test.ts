/**
 * Body Reaction Benchmark trials: rounds, result, storage and separation from
 * touch. Synthetic data only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BODY_TRIAL_MAX_DELAY_MS,
  BODY_TRIAL_MIN_DELAY_MS,
  BODY_TRIAL_ROUND_COUNT,
  BODY_TRIAL_RULES,
  BODY_TRIAL_VERSION,
  bodyBestGroupKey,
  bodyBestGroupLabel,
  buildBodyTrialResult,
  buildBodyTrialRounds,
  normalizeBodyTrialRecord,
  resolveBodyTrialCueStyle,
  toSessionFrame,
} from '../input/bodyReactionTrials';
import type { TrialOutcome } from '../input/reactionTrial';
import {
  clearStats,
  getBodyBestGroups,
  getBodyPersonalBests,
  getComparablePersonalBest,
  loadStats,
  recordRound,
} from '../utils/sessionStats';
import { getStatsGroupSummary, getSportTrendSummaries } from '../utils/readinessMetrics';
import { estimatePercentileForRound, getFriendLeaderboard, getLatestBenchmarkRound } from '../utils/progression';
import { bodyModeAccess, resolveInputMethodForRound } from '../utils/ageGate';
import type { GameResult } from '../types/game';

const valid = (responseMs: number, direction: 'left' | 'right' | 'up' = 'left'): TrialOutcome => ({
  status: 'valid',
  responseMs,
  direction,
});

const touchBenchmark = (overrides: Partial<GameResult> = {}): GameResult => ({
  score: 18,
  misses: 2,
  bestStreak: 9,
  mode: 'reactionBenchmark',
  modeName: 'Cheetah Burst',
  sport: 'soccer',
  medianReactionTimeMs: 290,
  benchmarkScore: 71,
  reactionTimesMs: [280, 290, 300],
  ...overrides,
});

const bodyResult = (kind: 'simple' | 'choice', times: number[], cueStyle: GameResult['cueStyle'] = 'visual') =>
  buildBodyTrialResult({
    kind,
    cueStyle: cueStyle ?? 'visual',
    outcomes: times.map(ms => valid(ms)),
    modeName: 'Cheetah Burst',
    sport: 'soccer',
  });

afterEach(() => {
  clearStats();
  vi.unstubAllEnvs();
});

describe('body trial rounds', () => {
  it('gives eight rounds with a 1.5 to 4 second wait', () => {
    for (const kind of ['simple', 'choice'] as const) {
      const rounds = buildBodyTrialRounds(kind);
      expect(rounds).toHaveLength(BODY_TRIAL_ROUND_COUNT);
      for (const round of rounds) {
        expect(round.delayMs).toBeGreaterThanOrEqual(BODY_TRIAL_MIN_DELAY_MS);
        expect(round.delayMs).toBeLessThanOrEqual(BODY_TRIAL_MAX_DELAY_MS);
      }
    }
  });

  it('never repeats a choice cue twice in a row, and uses only left, right and jump', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const rounds = buildBodyTrialRounds('choice', random, 200);
    for (let i = 1; i < rounds.length; i += 1) expect(rounds[i]!.cue).not.toBe(rounds[i - 1]!.cue);
    expect(new Set(rounds.map(round => round.cue))).toEqual(new Set(['left', 'right', 'up']));
  });

  it('uses the window of the earlier body benchmark and a 180 ms guess floor', () => {
    expect(BODY_TRIAL_RULES).toEqual({ windowMs: 1800, floorMs: 180, minConfidence: 0.5, maxFrameGapMs: 250 });
  });

  it('allows every cue style, including sound only', () => {
    expect(resolveBodyTrialCueStyle('soundOnly')).toBe('soundOnly');
    expect(resolveBodyTrialCueStyle(undefined)).toBe('visual');
  });

  it('reads the middle and tracking quality from the engine state', () => {
    const base = { status: 'ready', calibrationProgress: 1, lane: 0, jump: false, squat: false, trackingQuality: 'good', confidence: 0.9, calibration: 'calibrated', calibrationStuck: false } as const;
    expect(toSessionFrame({ nowMs: 5, mediaTimeS: 1, state: base, event: null })).toMatchObject({ ready: true, neutral: true, detected: true });
    expect(toSessionFrame({ nowMs: 5, mediaTimeS: 1, state: { ...base, lane: 1 }, event: null }).neutral).toBe(false);
    expect(toSessionFrame({ nowMs: 5, mediaTimeS: 1, state: { ...base, status: 'no_body', trackingQuality: 'lost' }, event: null })).toMatchObject({ ready: false, trackingQuality: 'lost' });
  });
});

describe('body trial result', () => {
  it('is a body round with camera-estimated counts and no touch benchmark score', () => {
    const result = buildBodyTrialResult({
      kind: 'choice',
      cueStyle: 'soundAndVisual',
      outcomes: [
        valid(400),
        valid(420, 'right'),
        { status: 'false_start', reason: 'before_cue' },
        { status: 'wrong_direction', responseMs: 380, direction: 'left' },
        valid(460, 'up'),
        { status: 'tracking_lost' },
        { status: 'missed' },
        valid(500),
      ],
      modeName: 'Cheetah Burst',
    });
    expect(result).toMatchObject({
      mode: 'reactionBenchmark',
      inputMethod: 'body',
      cueStyle: 'soundAndVisual',
      score: 4,
      misses: 4,
      totalAttempts: 8,
      medianReactionTimeMs: 440,
      reactionTimesMs: [400, 420, 460, 500],
    });
    expect(result.benchmarkScore).toBeUndefined();
    expect(result.bodyTrial).toMatchObject({
      version: BODY_TRIAL_VERSION,
      kind: 'choice',
      measurement: 'camera_estimated',
      valid: 4,
      invalid: 4,
      falseStarts: 1,
      wrongDirections: 1,
      missed: 1,
      trackingInterruptions: 1,
      bestMs: 400,
      directionAccuracyPct: 80,
    });
  });

  it('gives no median with fewer than three valid rounds', () => {
    const result = bodyResult('simple', [400, 420]);
    expect(result.medianReactionTimeMs).toBeUndefined();
    expect(result.bodyTrial?.bestMs).toBeNull();
    expect(result.cueStyle).toBeUndefined();
  });

  it('reads stored records back and drops anything that is not one', () => {
    const record = bodyResult('simple', [400, 410, 420]).bodyTrial!;
    expect(normalizeBodyTrialRecord(JSON.parse(JSON.stringify(record)))).toEqual(record);
    expect(normalizeBodyTrialRecord(null)).toBeNull();
    expect(normalizeBodyTrialRecord({ kind: 'simple' })).toBeNull();
    expect(normalizeBodyTrialRecord({ ...record, kind: 'other' })).toBeNull();
    expect(normalizeBodyTrialRecord({ ...record, valid: -3, directionAccuracyPct: 50 })).toMatchObject({ valid: 0, directionAccuracyPct: null });
  });
});

describe('body trial storage and separation', () => {
  it('keeps the trial record in the round meta that is synced, with no schema change', () => {
    const round = recordRound(bodyResult('choice', [400, 410, 420]));
    expect(round.meta?.inputMethod).toBe('body');
    expect(round.meta?.bodyTrial?.kind).toBe('choice');
    const stored = loadStats().rounds[0]!;
    expect(stored.meta?.bodyTrial).toEqual(round.meta?.bodyTrial);
    expect(stored.benchmarkScore).toBeUndefined();
  });

  it('drops a trial record from a round that is not a body round', () => {
    const record = bodyResult('simple', [400, 410, 420]).bodyTrial;
    const round = recordRound({ ...touchBenchmark(), bodyTrial: record });
    expect(round.meta?.bodyTrial).toBeUndefined();
  });

  it('leaves touch bests, history summaries and the leaderboard as they were', () => {
    recordRound(touchBenchmark());
    const before = loadStats();
    const summaryBefore = getStatsGroupSummary(before);
    const trendsBefore = getSportTrendSummaries(before);
    const boardBefore = getFriendLeaderboard(before, 'You', 'reactionBenchmark');

    recordRound(bodyResult('simple', [250, 260, 270]));
    recordRound(bodyResult('choice', [300, 310, 320]));
    const after = loadStats();
    expect(after.pbs.reactionBenchmark).toEqual(before.pbs.reactionBenchmark);
    expect(getStatsGroupSummary(after)).toEqual(summaryBefore);
    expect(getSportTrendSummaries(after)).toEqual(trendsBefore);
    expect(getFriendLeaderboard(after, 'You', 'reactionBenchmark')).toEqual(boardBefore);
    expect(getLatestBenchmarkRound(after)?.meta?.inputMethod).toBeUndefined();
  });

  it('treats rounds saved without an input as touch', () => {
    recordRound(touchBenchmark({ medianReactionTimeMs: 310 }));
    const stats = loadStats();
    expect(stats.rounds[0]!.meta?.inputMethod).toBeUndefined();
    expect(stats.pbs.reactionBenchmark?.medianReactionTimeMs).toBe(310);
    expect(getBodyPersonalBests(stats).reactionBenchmark).toBeUndefined();
  });

  it('keeps simple, choice, each cue style and earlier body rounds apart', () => {
    recordRound(bodyResult('simple', [250, 260, 270]));
    recordRound(bodyResult('simple', [350, 360, 370], 'soundOnly'));
    recordRound(bodyResult('choice', [400, 410, 420]));
    recordRound(touchBenchmark({ inputMethod: 'body', medianReactionTimeMs: 200, benchmarkScore: undefined }));
    const stats = loadStats();

    const comparable = (result: GameResult) => getComparablePersonalBest(stats, result)?.medianReactionTimeMs;
    expect(comparable(bodyResult('simple', [1, 1, 1]))).toBe(260);
    expect(comparable(bodyResult('simple', [1, 1, 1], 'soundOnly'))).toBe(360);
    expect(comparable(bodyResult('choice', [1, 1, 1]))).toBe(410);
    expect(comparable(bodyResult('choice', [1, 1, 1], 'soundAndVisual'))).toBeUndefined();
    expect(comparable(touchBenchmark({ inputMethod: 'body' }))).toBe(200);
    expect(comparable(touchBenchmark())).toBeUndefined();

    expect(getBodyBestGroups(stats).map(group => [group.label, group.bestMedianMs])).toEqual([
      ['Choice · Visual', 410],
      ['Earlier body rounds · Visual', 200],
      ['Simple · Sound only', 360],
      ['Simple · Visual', 260],
    ]);
  });

  it('ranks a body round only against the same body group', () => {
    recordRound(touchBenchmark({ score: 2, misses: 18 }));
    recordRound(touchBenchmark({ score: 3, misses: 17 }));
    const lone = recordRound(bodyResult('simple', [250, 260, 270]));
    // With no other round in its group, the estimate falls back to its own numbers.
    const fallback = Math.round(Math.max(18, Math.min(97, lone.accuracy * 0.55 + Math.min(lone.score, 55) * 0.8)));
    expect(estimatePercentileForRound(lone, loadStats())).toBe(fallback);
  });

  it('labels group keys plainly', () => {
    expect(bodyBestGroupKey({ mode: 'reactionBenchmark', meta: {} })).toBe('reactionBenchmark|legacy|visual');
    expect(bodyBestGroupLabel('reactionBenchmark|choice|soundAndVisual')).toBe('Choice · Sound + visual');
  });
});

describe('switches and age', () => {
  it('trials are off unless both body modes and the trials switch are on', async () => {
    const load = async () => {
      vi.resetModules();
      return (await import('../config/featureFlags')).bodyReactionTrialsEnabled();
    };
    expect(await load()).toBe(false);
    vi.stubEnv('VITE_ENABLE_BODY_REACTION_TRIALS', 'true');
    expect(await load()).toBe(false);
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    expect(await load()).toBe(true);
    vi.stubEnv('VITE_ENABLE_BODY_REACTION_TRIALS', '');
    expect(await load()).toBe(false);
  });

  it('only adults reach body play: under-18 and unknown ages stay on touch', () => {
    const settings = { inputMethod: 'body' as const, sensitivity: 'medium' as const };
    expect(resolveInputMethodForRound('reactionBenchmark', { ...settings, ageGroup: '18plus' }, true)).toBe('body');
    expect(resolveInputMethodForRound('reactionBenchmark', { ...settings, ageGroup: '13to17' }, true)).toBe('touch');
    expect(resolveInputMethodForRound('reactionBenchmark', { ...settings, ageGroup: 'under13' }, true)).toBe('touch');
    expect(resolveInputMethodForRound('reactionBenchmark', { ...settings, ageGroup: null }, true)).toBe('touch');
    expect(resolveInputMethodForRound('reactionBenchmark', { ...settings, ageGroup: '18plus' }, false)).toBe('touch');
    expect(bodyModeAccess(null)).toMatchObject({ allowed: false, reason: 'age_unknown' });
  });
});
