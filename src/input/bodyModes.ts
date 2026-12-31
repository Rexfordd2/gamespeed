import type { GameModeType, Target } from '../types/game';
import { getBodySwipeLifespanSeconds, type BodyGesture } from './bodyInput';

/**
 * Modes that can be played with the camera instead of touch.
 * - Swipe Strike: the move must match the arrow.
 * - Reaction Benchmark: any move as soon as the target shows. A move with no
 *   target showing is a false start.
 * - Scan check (Peripheral Pulse with the camera): lean or step toward each
 *   side target, jump for a middle one.
 */
export const BODY_MODES = ['swipeStrike', 'reactionBenchmark', 'peripheralPulse'] as const;
export type BodyMode = (typeof BODY_MODES)[number];

export const isBodyMode = (mode: string): mode is BodyMode =>
  (BODY_MODES as readonly string[]).includes(mode);

export const BODY_MODE_NAMES: Record<BodyMode, string> = {
  swipeStrike: 'Body Swipe Strike',
  reactionBenchmark: 'Body Reaction Benchmark',
  peripheralPulse: 'Scan check',
};

export const BODY_MODE_HOW_TO: Record<BodyMode, string> = {
  swipeStrike: 'Lean or step left and right, jump for up, and squat for down.',
  reactionBenchmark:
    'Stand still in the middle. When the target shows, move: step, jump or squat. Moving before it shows counts as a false start.',
  peripheralPulse:
    'Keep your eyes on the middle. Lean or step toward each side target before it fades, and jump for one in the middle.',
};

/** How long each target stays up when played with the body. */
export const REACTION_BODY_LIFESPAN_SECONDS = 1.8;
export const SCAN_BODY_LIFESPAN_SECONDS = 2.6;

export const getBodyLifespanSeconds = (mode: BodyMode, roundProgress: number): number => {
  if (mode === 'reactionBenchmark') return REACTION_BODY_LIFESPAN_SECONDS;
  if (mode === 'peripheralPulse') return SCAN_BODY_LIFESPAN_SECONDS;
  return getBodySwipeLifespanSeconds(roundProgress);
};

export type BodyAnswer =
  | { kind: 'hit'; targetId: string }
  /** A wrong or early move. targetId is the target it costs, if any. */
  | { kind: 'miss'; targetId: string | null }
  | { kind: 'ignore' };

const SIDE_SPLIT = 45;

/** What a body move does in each mode, given the targets on screen. */
export const answerBodyGesture = (
  mode: GameModeType,
  gesture: BodyGesture,
  targets: readonly Target[],
): BodyAnswer => {
  if (mode === 'swipeStrike') {
    const target = targets[0];
    if (!target?.swipeDirection) return { kind: 'ignore' };
    return gesture === target.swipeDirection
      ? { kind: 'hit', targetId: target.id }
      : { kind: 'miss', targetId: target.id };
  }
  if (mode === 'reactionBenchmark') {
    const target = targets[0];
    return target ? { kind: 'hit', targetId: target.id } : { kind: 'miss', targetId: null };
  }
  if (mode === 'peripheralPulse') {
    if (targets.length === 0) return { kind: 'ignore' };
    const wanted = targets.find(target => {
      if (gesture === 'left') return target.x < SIDE_SPLIT;
      if (gesture === 'right') return target.x > 100 - SIDE_SPLIT;
      return target.x >= SIDE_SPLIT && target.x <= 100 - SIDE_SPLIT;
    });
    return wanted ? { kind: 'hit', targetId: wanted.id } : { kind: 'miss', targetId: null };
  }
  return { kind: 'ignore' };
};
