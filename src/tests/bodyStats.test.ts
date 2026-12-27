import { afterEach, describe, expect, it } from 'vitest';
import {
  clearStats,
  getBodyPersonalBests,
  getComparablePersonalBest,
  getSoundOnlyPersonalBests,
  loadStats,
  recordRound,
} from '../utils/sessionStats';
import { GameResult } from '../types/game';

const swipeResult = (overrides: Partial<GameResult>): GameResult => ({
  score: 10,
  misses: 2,
  bestStreak: 5,
  mode: 'swipeStrike',
  modeName: 'Jaguar Claw',
  sport: 'soccer',
  ...overrides,
});

describe('body rounds in stats', () => {
  afterEach(() => clearStats());

  it('marks a body round in its saved details', () => {
    const round = recordRound(swipeResult({ inputMethod: 'body' }));
    expect(round.meta?.inputMethod).toBe('body');
    expect(loadStats().rounds[0].meta?.inputMethod).toBe('body');
    expect(recordRound(swipeResult({})).meta?.inputMethod).toBeUndefined();
  });

  it('keeps body bests apart from touch and sound-only bests', () => {
    recordRound(swipeResult({ score: 8 }));
    recordRound(swipeResult({ score: 30, inputMethod: 'body' }));
    recordRound(swipeResult({ score: 25, inputMethod: 'body', cueStyle: 'soundOnly' }));
    const stats = loadStats();
    expect(stats.pbs.swipeStrike?.score).toBe(8);
    expect(getBodyPersonalBests(stats).swipeStrike?.score).toBe(30);
    expect(getSoundOnlyPersonalBests(stats).swipeStrike).toBeUndefined();
    expect(getComparablePersonalBest(stats, swipeResult({ inputMethod: 'body' }))?.score).toBe(30);
    expect(getComparablePersonalBest(stats, swipeResult({}))?.score).toBe(8);
  });
});
