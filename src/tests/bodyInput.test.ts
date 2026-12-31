import { describe, expect, it } from 'vitest';
import {
  BODY_GESTURE_COOLDOWN_MS,
  LiveMovementState,
  PoseLandmarkLike,
  createBodyGestureDetector,
  createLiveMovementReader,
  gestureFromKey,
  getBodySwipeLifespanSeconds,
  getBodySwipeTimingWindow,
  readBody,
} from '../input/bodyInput';
import { getSwipeTimingWindow } from '../utils/modeMechanics';

/** A 33-point pose with shoulders and hips placed in camera x (not mirrored). */
const pose = (input: { cx?: number; shoulderY?: number; hipY?: number; visibility?: number } = {}) => {
  const cx = input.cx ?? 0.5;
  const shoulderY = input.shoulderY ?? 0.35;
  const hipY = input.hipY ?? 0.6;
  const visibility = input.visibility ?? 0.95;
  const points: PoseLandmarkLike[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  points[11] = { x: cx + 0.1, y: shoulderY, visibility };
  points[12] = { x: cx - 0.1, y: shoulderY, visibility };
  points[23] = { x: cx + 0.066, y: hipY, visibility };
  points[24] = { x: cx - 0.066, y: hipY, visibility };
  return points;
};

const calibrated = () => {
  const reader = createLiveMovementReader({ calibrationFrames: 4 });
  for (let i = 0; i < 4; i += 1) reader.update(pose());
  return reader;
};

const ready = (patch: Partial<LiveMovementState> = {}): LiveMovementState => ({
  status: 'ready',
  calibrationProgress: 1,
  lane: 0,
  jump: false,
  squat: false,
  ...patch,
});

describe('body reader', () => {
  it('needs shoulders and hips in view', () => {
    expect(readBody(pose({ visibility: 0.3 }))).toBeNull();
    expect(readBody(null)).toBeNull();
    expect(createLiveMovementReader().update(pose({ visibility: 0.3 })).status).toBe('partial_body');
    expect(createLiveMovementReader().update([]).status).toBe('no_body');
  });

  it('takes a still reading before it reads moves', () => {
    const reader = createLiveMovementReader({ calibrationFrames: 4 });
    expect(reader.update(pose()).status).toBe('calibrating');
    reader.update(pose());
    reader.update(pose());
    expect(reader.update(pose()).status).toBe('ready');
  });

  it("reads a lean to the camera's left as the player's right (mirrored view)", () => {
    const reader = calibrated();
    let state = reader.update(pose({ cx: 0.38 }));
    state = reader.update(pose({ cx: 0.38 }));
    expect(state.lane).toBe(1);
    for (let i = 0; i < 4; i += 1) state = reader.update(pose({ cx: 0.62 }));
    expect(state.lane).toBe(-1);
  });

  it('reads a jump and a squat', () => {
    const jumpReader = calibrated();
    let state = jumpReader.update(pose({ shoulderY: 0.27, hipY: 0.52 }));
    state = jumpReader.update(pose({ shoulderY: 0.27, hipY: 0.52 }));
    expect(state.jump).toBe(true);

    const squatReader = calibrated();
    let squat = squatReader.update(pose({ shoulderY: 0.45 }));
    squat = squatReader.update(pose({ shoulderY: 0.45 }));
    expect(squat.squat).toBe(true);
  });
});

describe('body gesture detector', () => {
  it('turns a lean into one move as it starts, not one per frame', () => {
    const detector = createBodyGestureDetector();
    expect(detector.update(ready({ lane: -1 }), 1000)).toBe('left');
    expect(detector.update(ready({ lane: -1 }), 1033)).toBeNull();
    expect(detector.update(ready({ lane: -1 }), 1066)).toBeNull();
    expect(detector.update(ready(), 1400)).toBeNull();
    expect(detector.update(ready({ lane: 1 }), 1800)).toBe('right');
  });

  it('turns a jump into up', () => {
    const detector = createBodyGestureDetector();
    expect(detector.update(ready({ jump: true }), 0)).toBe('up');
    expect(detector.update(ready({ jump: true }), 33)).toBeNull();
  });

  it('needs a squat to be held briefly before it counts as down', () => {
    const detector = createBodyGestureDetector({ squatHoldMs: 200 });
    expect(detector.update(ready({ squat: true }), 0)).toBeNull();
    expect(detector.update(ready({ squat: true }), 100)).toBeNull();
    expect(detector.update(ready({ squat: true }), 210)).toBe('down');
    expect(detector.update(ready({ squat: true }), 400)).toBeNull();
  });

  it('ignores a dip that is too short to be a squat', () => {
    const detector = createBodyGestureDetector({ squatHoldMs: 200 });
    detector.update(ready({ squat: true }), 0);
    expect(detector.update(ready(), 120)).toBeNull();
    expect(detector.update(ready({ squat: true }), 200)).toBeNull();
  });

  it('drops a second move inside the cooldown', () => {
    const detector = createBodyGestureDetector();
    expect(detector.update(ready({ lane: 1 }), 0)).toBe('right');
    expect(detector.update(ready({ lane: -1 }), BODY_GESTURE_COOLDOWN_MS - 10)).toBeNull();
  });

  it('reports nothing while the body is out of view, and starts fresh after', () => {
    const detector = createBodyGestureDetector();
    detector.update(ready({ lane: -1 }), 0);
    expect(detector.update({ ...ready({ lane: -1 }), status: 'no_body' }, 500)).toBeNull();
    expect(detector.update(ready({ lane: -1 }), 900)).toBe('left');
  });
});

describe('body timing', () => {
  it('gives about 1.6 s easing to 1.1 s over the round', () => {
    expect(getBodySwipeLifespanSeconds(0)).toBe(1.6);
    expect(getBodySwipeLifespanSeconds(0.5)).toBe(1.35);
    expect(getBodySwipeLifespanSeconds(1)).toBe(1.1);
    expect(getBodySwipeLifespanSeconds(4)).toBe(1.1);
  });

  it('opens a little later than a finger window and stays open to the end', () => {
    const body = getBodySwipeTimingWindow(1600);
    const touch = getSwipeTimingWindow(1600, 390);
    expect(body.openAtMs).toBeGreaterThanOrEqual(touch.openAtMs);
    expect(body.closeAtMs).toBe(1560);
    expect(body.closeAtMs).toBeGreaterThan(touch.closeAtMs);
  });

  it('maps arrow keys for laptop testing', () => {
    expect(gestureFromKey('ArrowLeft')).toBe('left');
    expect(gestureFromKey('ArrowDown')).toBe('down');
    expect(gestureFromKey('a')).toBeNull();
  });
});
