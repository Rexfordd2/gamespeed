import { describe, expect, it } from 'vitest';
import type { Target } from '../types/game';
import {
  REACTION_BODY_LIFESPAN_SECONDS,
  SCAN_BODY_LIFESPAN_SECONDS,
  answerBodyGesture,
  getBodyLifespanSeconds,
  isBodyMode,
} from '../input/bodyModes';
import { resolveInputMethodForRound } from '../utils/ageGate';

const target = (id: string, x: number, extra: Partial<Target> = {}): Target => ({
  id,
  x,
  y: 50,
  type: 'monkey',
  createdAt: 0,
  duration: 1,
  lifespan: 1,
  ...extra,
});

describe('body modes', () => {
  it('covers Swipe Strike, Reaction Benchmark and Peripheral Pulse only', () => {
    expect(isBodyMode('swipeStrike')).toBe(true);
    expect(isBodyMode('reactionBenchmark')).toBe(true);
    expect(isBodyMode('peripheralPulse')).toBe(true);
    expect(isBodyMode('quickTap')).toBe(false);
    expect(isBodyMode('sequenceMemory')).toBe(false);
  });

  it('opens body play for adults in those modes only, and only with the switch on', () => {
    const adultBody = { inputMethod: 'body' as const, ageGroup: '18plus' as const, sensitivity: 'medium' as const };
    expect(resolveInputMethodForRound('reactionBenchmark', adultBody, true)).toBe('body');
    expect(resolveInputMethodForRound('peripheralPulse', adultBody, true)).toBe('body');
    expect(resolveInputMethodForRound('quickTap', adultBody, true)).toBe('touch');
    expect(resolveInputMethodForRound('reactionBenchmark', adultBody, false)).toBe('touch');
    expect(
      resolveInputMethodForRound('reactionBenchmark', { ...adultBody, ageGroup: '13to17' }, true),
    ).toBe('touch');
  });

  it('gives body targets more time than taps', () => {
    expect(getBodyLifespanSeconds('reactionBenchmark', 0.5)).toBe(REACTION_BODY_LIFESPAN_SECONDS);
    expect(getBodyLifespanSeconds('peripheralPulse', 0.5)).toBe(SCAN_BODY_LIFESPAN_SECONDS);
    expect(REACTION_BODY_LIFESPAN_SECONDS).toBeGreaterThan(1.2);
    expect(getBodyLifespanSeconds('swipeStrike', 0)).toBe(1.6);
  });
});

describe('answerBodyGesture', () => {
  it('Swipe Strike: the move must match the arrow', () => {
    const cue = [target('s1', 50, { swipeDirection: 'left' })];
    expect(answerBodyGesture('swipeStrike', 'left', cue)).toEqual({ kind: 'hit', targetId: 's1' });
    expect(answerBodyGesture('swipeStrike', 'up', cue)).toEqual({ kind: 'miss', targetId: 's1' });
    expect(answerBodyGesture('swipeStrike', 'up', [])).toEqual({ kind: 'ignore' });
  });

  it('Reaction Benchmark: any move hits, a move with nothing showing is a false start', () => {
    expect(answerBodyGesture('reactionBenchmark', 'down', [target('r1', 30)])).toEqual({
      kind: 'hit',
      targetId: 'r1',
    });
    expect(answerBodyGesture('reactionBenchmark', 'up', [])).toEqual({ kind: 'miss', targetId: null });
  });

  it('Scan check: lean toward each side, jump for the middle', () => {
    const pulse = [target('l', 24), target('r', 76), target('c', 50)];
    expect(answerBodyGesture('peripheralPulse', 'left', pulse)).toEqual({ kind: 'hit', targetId: 'l' });
    expect(answerBodyGesture('peripheralPulse', 'right', pulse)).toEqual({ kind: 'hit', targetId: 'r' });
    expect(answerBodyGesture('peripheralPulse', 'up', pulse)).toEqual({ kind: 'hit', targetId: 'c' });
    expect(answerBodyGesture('peripheralPulse', 'left', [target('r', 76)])).toEqual({
      kind: 'miss',
      targetId: null,
    });
    expect(answerBodyGesture('peripheralPulse', 'left', [])).toEqual({ kind: 'ignore' });
  });

  it('ignores moves in modes without body play', () => {
    expect(answerBodyGesture('quickTap', 'left', [target('q', 10)])).toEqual({ kind: 'ignore' });
  });
});
