import type { MovementEngineState } from '../input/movementEngine';
import type { VisionNotice } from './session';
import type { MoveAnswer, VisionTrial } from './types';

/**
 * Words for camera play in Sport Vision: what each move is called, which moves
 * a set needs, and plain lines that tell the player what the camera is reading.
 */

export const MOVE_LABEL: Record<MoveAnswer, string> = {
  left: 'Lean left',
  right: 'Lean right',
  up: 'Jump',
  down: 'Squat',
};

export const MOVE_HOW: Record<MoveAnswer, string> = {
  left: 'A full step or big lean to your left',
  right: 'A full step or big lean to your right',
  up: 'A real jump, both feet off the floor',
  down: 'A deep squat, held for a moment',
};

const ORDER: readonly MoveAnswer[] = ['left', 'right', 'up', 'down'];

/** The moves a camera set can ask for, in a fixed order. */
export const neededMoves = (trials: readonly VisionTrial[]): MoveAnswer[] => {
  const found = new Set<MoveAnswer>();
  for (const trial of trials) {
    const response = trial.response;
    switch (response.kind) {
      case 'timing':
        found.add(response.bodyAnswer);
        break;
      case 'read':
        response.options.forEach(move => found.add(move));
        break;
      case 'predict':
        found.add(response.answer);
        break;
      case 'firstArrival':
        response.bodyAnswers?.forEach(move => found.add(move));
        break;
      case 'goNoGo':
        // Any move is a swing; leaning is the easiest to read.
        found.add('left');
        found.add('right');
        break;
      default:
        break;
    }
  }
  const moves = ORDER.filter(move => found.has(move));
  return moves.length > 0 ? moves : ['left', 'right'];
};

export type TrackingLevel = 'good' | 'hold' | 'back' | 'lost';

/** How well the camera sees the player right now, for the status chip. */
export const trackingLevel = (state: MovementEngineState | null): TrackingLevel => {
  if (!state) return 'lost';
  if (state.status === 'no_body') return 'lost';
  if (state.status === 'partial_body') return 'back';
  if (state.status === 'calibrating') return 'hold';
  return 'good';
};

export const TRACKING_TEXT: Record<TrackingLevel, string> = {
  good: 'Camera sees you',
  hold: 'Stand in the middle and hold still: reading your stance',
  back: 'Step back until your shoulders and hips show',
  lost: 'Step into view, 2 to 3 metres (7 to 10 feet) from the phone',
};

/** True when the player is standing in the middle, so the next move can be read. */
export const isNeutral = (state: MovementEngineState | null) =>
  !!state && state.status === 'ready' && state.lane === 0 && !state.jump && !state.squat;

const listMoves = (moves: readonly MoveAnswer[]) => {
  const words = moves.map(move => MOVE_LABEL[move].toLowerCase());
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
};

export const noticeText = (notice: VisionNotice): string => {
  const moved = MOVE_LABEL[notice.moved];
  switch (notice.kind) {
    case 'tooSoon':
      return `${moved} read, but too soon. Come back to the middle and move as it reaches you.`;
    case 'waitForBall':
      return `${moved} read before the ball left. Wait for it, then move.`;
    case 'waitForVanish':
      return `${moved} read. Wait until the ball vanishes, then move.`;
    case 'notThisMove':
      return `${moved} read. This ball takes ${listMoves(notice.options ?? [])}.`;
  }
};
