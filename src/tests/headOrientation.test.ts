/**
 * Head orientation reader on made-up pose frames (see fixtures/headPose.ts).
 * Synthetic only: these check the rules, not how the real tracker behaves.
 */
import { describe, expect, it } from 'vitest';
import {
  HEAD_TUNING,
  buildHeadBaseline,
  classifyHead,
  createHeadTracker,
  measureHead,
  readHead,
  type HeadTracker,
} from '../input/headOrientation';
import { flipX, headPose, type HeadPoseInput } from './fixtures/headPose';

const STEP = 34;

function calibrated(options: Parameters<typeof createHeadTracker>[0] = {}, pose: HeadPoseInput = {}) {
  const tracker = createHeadTracker(options);
  let now = 0;
  for (let i = 0; i < HEAD_TUNING.calibrationReads; i += 1) {
    now += STEP;
    tracker.update(options.mirrored === false ? flipX(headPose(pose)) : headPose(pose), now);
  }
  expect(tracker.state().status).toBe('ready');
  return { tracker, now };
}

function feed(tracker: HeadTracker, start: number, poses: HeadPoseInput[], extra: { bodyMoving?: boolean; flip?: boolean } = {}) {
  let now = start;
  const out = poses.map(pose => {
    now += STEP;
    const points = extra.flip ? flipX(headPose(pose)) : headPose(pose);
    return { now, ...tracker.update(points, now, { bodyMoving: extra.bodyMoving }) };
  });
  return { out, now, events: out.flatMap(row => (row.event ? [row.event] : [])) };
}

describe('readHead', () => {
  it('reads the nose, ear pair and shoulders from a front-camera frame', () => {
    const reading = readHead(headPose());
    expect(reading).not.toBeNull();
    expect(reading!.source).toBe('ears');
    expect(reading!.earOffset).toBeCloseTo(0, 5);
    expect(reading!.shoulderWidth).toBeCloseTo(0.2, 5);
  });

  it('gives nothing without the nose, without the shoulders, or with neither ears nor eyes', () => {
    expect(readHead(headPose({ noseVisibility: 0.2 }))).toBeNull();
    expect(readHead(headPose({ shoulderVisibility: 0.2 }))).toBeNull();
    expect(readHead(headPose({ hideEars: true, hideEyes: true }))).toBeNull();
    expect(readHead(null)).toBeNull();
    expect(readHead([])).toBeNull();
  });

  it('falls back to the eyes when the ears are hidden (hair, a hat)', () => {
    const reading = readHead(headPose({ hideEars: true }));
    expect(reading!.source).toBe('eyes');
    expect(reading!.earOffset).toBeNull();
    expect(reading!.eyeOffset).toBeCloseTo(0, 5);
  });
});

describe('still reading', () => {
  it('needs steady reads: a head that keeps moving never finishes it', () => {
    const tracker = createHeadTracker();
    let now = 0;
    for (let i = 0; i < 40; i += 1) {
      now += STEP;
      tracker.update(headPose({ yawDeg: i % 2 === 0 ? -12 : 12 }), now);
    }
    expect(tracker.state().status).toBe('calibrating');
  });

  it('restarts when the head goes out of view part way', () => {
    const tracker = createHeadTracker();
    let now = 0;
    for (let i = 0; i < HEAD_TUNING.calibrationReads - 1; i += 1) tracker.update(headPose(), (now += STEP));
    tracker.update(null, (now += STEP));
    expect(tracker.state().status).toBe('no_head');
    tracker.update(headPose(), (now += STEP));
    expect(tracker.state().calibrationProgress).toBeLessThan(0.2);
  });

  it('builds a baseline from the eyes alone when the ears were never in view', () => {
    const reads = Array.from({ length: 10 }, () => readHead(headPose({ hideEars: true }))!);
    const baseline = buildHeadBaseline(reads)!;
    expect(baseline.earOffset).toBeNull();
    expect(baseline.neckSource).toBe('eyes');
    expect(baseline.earWidth).toBeNull();
    expect(baseline.eyeWidth).toBeGreaterThan(0);
  });
});

describe('neutral and turns', () => {
  it('facing the phone reads as neutral with no event', () => {
    const { tracker, now } = calibrated();
    const { out, events } = feed(tracker, now, Array.from({ length: 20 }, () => ({ yawDeg: 0 })));
    expect(events).toHaveLength(0);
    expect(out.every(row => row.state.classification === 'neutral')).toBe(true);
    expect(out[out.length - 1]!.state.trackingQuality).toBe('good');
  });

  it('small natural head wobble stays neutral', () => {
    const { tracker, now } = calibrated();
    const { events, out } = feed(tracker, now, [3, -4, 5, -3, 4, 0].map(yawDeg => ({ yawDeg })));
    expect(events).toHaveLength(0);
    expect(out.every(row => row.state.classification === 'neutral')).toBe(true);
  });

  it.each([
    ['right', 25],
    ['left', -25],
  ] as const)('a comfortable turn to the %s gives one event that way', (direction, yawDeg) => {
    const { tracker, now } = calibrated();
    const ramp = [0, yawDeg * 0.4, yawDeg * 0.8, yawDeg, yawDeg, yawDeg].map(y => ({ yawDeg: y }));
    const { events, out } = feed(tracker, now, ramp);
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.kind).toBe('head');
    if (event.kind === 'head') expect(event.direction).toBe(direction);
    // The turn starts on the first read that left the middle, not when it was confirmed.
    expect(event.startedAtMs).toBe(out[1]!.now);
    expect(event.confidence).toBeGreaterThanOrEqual(0.5);
  });

  it('never needs an extreme turn: about 20 degrees is enough at medium', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [20, 20, 20].map(yawDeg => ({ yawDeg })));
    expect(events).toHaveLength(1);
  });

  it('sensitivity sets how big a turn counts', () => {
    const small = [15, 15, 15].map(yawDeg => ({ yawDeg }));
    const medium = calibrated({ sensitivity: 'medium' });
    expect(feed(medium.tracker, medium.now, small).events).toHaveLength(0);
    const high = calibrated({ sensitivity: 'high' });
    expect(feed(high.tracker, high.now, small).events).toHaveLength(1);
    const low = calibrated({ sensitivity: 'low' });
    expect(feed(low.tracker, low.now, [20, 20, 20].map(yawDeg => ({ yawDeg }))).events).toHaveLength(0);
  });

  it('a one-frame spike is not a turn', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [0, 30, 0, 0].map(yawDeg => ({ yawDeg })));
    expect(events).toHaveLength(0);
  });
});

describe('mirrored camera', () => {
  it('a front camera frame (mirrored, the default) and an already flipped frame (mirrored false) agree', () => {
    const front = calibrated();
    const flipped = calibrated({ mirrored: false });
    const turn = [25, 25, 25].map(yawDeg => ({ yawDeg }));
    const a = feed(front.tracker, front.now, turn).events[0];
    const b = feed(flipped.tracker, flipped.now, turn, { flip: true }).events[0];
    expect(a?.kind === 'head' && a.direction).toBe('right');
    expect(b?.kind === 'head' && b.direction).toBe('right');
  });

  it('the wrong mirroring setting swaps the sides, which is why it is set once in one place', () => {
    const wrong = calibrated({ mirrored: false });
    const event = feed(wrong.tracker, wrong.now, [25, 25, 25].map(yawDeg => ({ yawDeg }))).events[0];
    expect(event?.kind === 'head' && event.direction).toBe('left');
  });
});

describe('telling a head turn from other moves', () => {
  it('turning the shoulders (head going with them) is a torso turn, not a head turn', () => {
    const { tracker, now } = calibrated();
    const { events, out } = feed(tracker, now, [40, 40, 40].map(torsoDeg => ({ torsoDeg })));
    expect(out[out.length - 1]!.state.classification).toBe('torso_rotation');
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('torso_rotation');
  });

  it('shoulders turning while the head stays facing the phone is also a torso turn', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [40, 40, 40].map(torsoDeg => ({ torsoDeg, headFollows: false })));
    expect(events.map(e => e.kind)).toEqual(['torso_rotation']);
  });

  it('a slight shoulder turn with a head turn still counts as the head', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [0, 1, 2].map(() => ({ yawDeg: 22, torsoDeg: 10 })));
    expect(events).toHaveLength(1);
    expect(events[0]!.kind).toBe('head');
  });

  it('stepping sideways is a body move', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [0.05, 0.08, 0.08].map(shift => ({ shift })));
    expect(events.map(e => e.kind)).toEqual(['body_moved']);
  });

  it('stepping toward the phone is a body move', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [1.3, 1.3, 1.3].map(scale => ({ scale })));
    expect(events.map(e => e.kind)).toEqual(['body_moved']);
  });

  it("the movement engine's lean, jump or squat makes it a body move", () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [{}, {}], { bodyMoving: true });
    expect(events.map(e => e.kind)).toEqual(['body_moved']);
  });

  it('classifyHead puts body and torso moves ahead of a head turn', () => {
    const base = { yaw: 0.3, torsoTurn: 0, shift: 0, scaleChange: 0, yawSource: 'ears' as const, confidence: 0.9 };
    expect(classifyHead(base, { sensitivity: 'medium' })).toBe('head_right');
    expect(classifyHead({ ...base, torsoTurn: 0.2 }, { sensitivity: 'medium' })).toBe('torso_rotation');
    expect(classifyHead({ ...base, shift: 0.5 }, { sensitivity: 'medium' })).toBe('body_moved');
    expect(classifyHead({ ...base, yaw: -0.1 }, { sensitivity: 'medium' })).toBe('between');
    expect(classifyHead(null, { sensitivity: 'medium' })).toBe('unstable');
  });
});

describe('poor tracking', () => {
  it('a covered nose is unreadable; scoring stops once it lasts past the grace period', () => {
    const { tracker, now } = calibrated();
    const { out } = feed(tracker, now, Array.from({ length: 10 }, () => ({ noseVisibility: 0.2 })));
    expect(out[0]!.state.classification).toBe('unstable');
    expect(out[0]!.state.trackingQuality).toBe('low');
    expect(out[out.length - 1]!.state.trackingQuality).toBe('lost');
    expect(out.every(row => row.event == null)).toBe(true);
  });

  it('weak head points lower the confidence carried by the turn', () => {
    const { tracker, now } = calibrated();
    const { events, out } = feed(
      tracker,
      now,
      [25, 25, 25].map(yawDeg => ({ yawDeg, earVisibility: 0.42, eyeVisibility: 0.4 })),
    );
    expect(out[out.length - 1]!.state.trackingQuality).toBe('low');
    expect(events[0]!.confidence).toBeLessThan(0.5);
  });

  it('with the ears hidden part way, the eyes carry the turn', () => {
    const { tracker, now } = calibrated();
    const { events, out } = feed(tracker, now, [25, 25, 25].map(yawDeg => ({ yawDeg, hideEars: true })));
    expect(out[out.length - 1]!.state.source).toBe('eyes');
    expect(events[0]?.kind === 'head' && events[0].direction).toBe('right');
  });

  it('shoulders out of view leave nothing to read', () => {
    const { tracker, now } = calibrated();
    const { out } = feed(tracker, now, [{ shoulderVisibility: 0.1 }]);
    expect(out[0]!.state.classification).toBe('unstable');
  });

  it('a tracking interruption (no pose at all) then recovery keeps the still reading', () => {
    const { tracker, now } = calibrated();
    let t = now;
    for (let i = 0; i < 10; i += 1) tracker.update(null, (t += STEP));
    expect(tracker.state().trackingQuality).toBe('lost');
    const back = feed(tracker, t, [{}, {}]);
    expect(back.out[back.out.length - 1]!.state.classification).toBe('neutral');
    expect(back.out[back.out.length - 1]!.state.trackingQuality).toBe('good');
  });
});

describe('return to the middle and repeated turns', () => {
  it('holding a turn gives one event; a second needs the head back in the middle', () => {
    const { tracker, now } = calibrated();
    const held = feed(tracker, now, Array.from({ length: 15 }, () => ({ yawDeg: 25 })));
    expect(held.events).toHaveLength(1);
    const between = feed(tracker, held.now, [12, 12, 25, 25].map(yawDeg => ({ yawDeg })));
    expect(between.events).toHaveLength(0);
    const back = feed(tracker, between.now, [0, 0, -25, -25].map(yawDeg => ({ yawDeg })));
    expect(back.events).toHaveLength(1);
    expect(back.events[0]?.kind === 'head' && back.events[0].direction).toBe('left');
  });

  it('a fast head shake only gives the next event after passing through the middle', () => {
    const { tracker, now } = calibrated();
    const { events } = feed(tracker, now, [25, 25, -25, -25, 0, -25, -25].map(yawDeg => ({ yawDeg })));
    // right, then the jump straight to left is not re-armed; after the middle, left counts.
    expect(events.map(e => (e.kind === 'head' ? e.direction : e.kind))).toEqual(['right', 'left']);
  });

  it('recalibrate drops the still reading', () => {
    const { tracker, now } = calibrated();
    tracker.recalibrate();
    expect(tracker.state().status).toBe('no_head');
    tracker.update(headPose(), now + STEP);
    expect(tracker.state().status).toBe('calibrating');
  });
});

describe('measureHead', () => {
  it('a distance change alone does not read as a head turn', () => {
    const baseline = buildHeadBaseline(Array.from({ length: 10 }, () => readHead(headPose())!))!;
    const nearer = measureHead(readHead(headPose({ scale: 1.15 }))!, baseline);
    expect(Math.abs(nearer.yaw!)).toBeLessThan(0.02);
    expect(nearer.scaleChange).toBeCloseTo(0.15, 2);
    expect(Math.abs(nearer.torsoTurn)).toBeLessThan(0.02);
  });
});
