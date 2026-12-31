import { afterEach, describe, expect, it } from 'vitest';
import {
  clearStats,
  getComparablePersonalBest,
  getSoundOnlyPersonalBests,
  loadStats,
  recordRound,
} from '../utils/sessionStats';
import { GameResult } from '../types/game';

const STORAGE_KEY = 'gamespeed_stats_v1';

const swipeResult = (overrides: Partial<GameResult>): GameResult => ({
  score: 10,
  misses: 2,
  bestStreak: 5,
  mode: 'swipeStrike',
  modeName: 'Jaguar Claw',
  sport: 'soccer',
  ...overrides,
});

describe('sound cue rounds in stats', () => {
  afterEach(() => {
    clearStats();
  });

  it('saves the cue style and crowd level on the round', () => {
    const round = recordRound(swipeResult({ cueStyle: 'soundOnly', crowdNoise: 'loud' }));
    expect(round.meta?.cueStyle).toBe('soundOnly');
    expect(round.meta?.crowdNoise).toBe('loud');

    const reloaded = loadStats().rounds[0];
    expect(reloaded.meta?.cueStyle).toBe('soundOnly');
    expect(reloaded.meta?.crowdNoise).toBe('loud');
  });

  it('leaves visual rounds with no sound fields', () => {
    const round = recordRound(swipeResult({}));
    expect(round.meta?.cueStyle).toBeUndefined();
    expect(round.meta?.crowdNoise).toBeUndefined();
  });

  it('keeps sound-only bests apart from the main bests', () => {
    recordRound(swipeResult({ score: 8 }));
    recordRound(swipeResult({ score: 20, cueStyle: 'soundOnly' }));

    const stats = loadStats();
    expect(stats.pbs.swipeStrike?.score).toBe(8);
    expect(getSoundOnlyPersonalBests(stats).swipeStrike?.score).toBe(20);
  });

  it('counts sound plus sight rounds toward the main bests', () => {
    recordRound(swipeResult({ score: 14, cueStyle: 'soundAndVisual' }));
    expect(loadStats().pbs.swipeStrike?.score).toBe(14);
  });

  it('compares a finished round with the matching best', () => {
    recordRound(swipeResult({ score: 8 }));
    recordRound(swipeResult({ score: 20, cueStyle: 'soundOnly' }));
    const stats = loadStats();

    expect(getComparablePersonalBest(stats, swipeResult({ cueStyle: 'soundOnly' }))?.score).toBe(20);
    expect(getComparablePersonalBest(stats, swipeResult({}))?.score).toBe(8);
  });

  it('ignores unknown sound values in stored rounds', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 2,
        rounds: [
          {
            ts: 1_700_000_000_000,
            mode: 'quickTap',
            modeName: 'Quick Tap',
            score: 5,
            misses: 1,
            accuracy: 83,
            bestStreak: 3,
            meta: { metricsVersion: 1, cueStyle: 'telepathy', crowdNoise: 'stadium' },
          },
        ],
        pbs: {},
      }),
    );
    const round = loadStats().rounds[0];
    expect(round.meta?.cueStyle).toBeUndefined();
    expect(round.meta?.crowdNoise).toBeUndefined();
  });
});
