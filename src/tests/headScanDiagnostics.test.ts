import { describe, expect, it } from 'vitest';
import { createHeadDiagnosticsLog } from '../input/headScanDiagnostics';
import type { HeadTrackerState } from '../input/headOrientation';

const head = (over: Partial<HeadTrackerState> & { yaw?: number } = {}): HeadTrackerState => {
  const { yaw = 0, ...rest } = over;
  return {
    status: 'ready',
    calibrationProgress: 1,
    classification: 'neutral',
    trackingQuality: 'good',
    confidence: 0.9,
    measures: { yaw, torsoTurn: 0, shift: 0, scaleChange: 0, yawSource: 'ears', confidence: 0.9 },
    source: 'ears',
    ...rest,
  } as HeadTrackerState;
};

describe('head diagnostics log', () => {
  it('reports still noise, turn peaks, classes and points used', () => {
    const log = createHeadDiagnosticsLog();
    log.add(head({ yaw: 0.02 }), 'wait');
    log.add(head({ yaw: -0.04 }), 'wait');
    log.add(head({ yaw: 0.31, classification: 'head_right' }), 'cue');
    log.add(head({ yaw: -0.22, classification: 'head_left', source: 'eyes', confidence: 0.6 }), 'cue');
    log.add(head({ classification: 'unstable', trackingQuality: 'lost', measures: null, source: null, confidence: 0 }), 'wait');
    const text = log.lines('medium').join('\n');
    expect(text).toContain('Turn needed: 0.20 (medium)');
    expect(text).toContain('Turn value while still, mean / p95 of size: 0.030 / 0.040 (2 frames)');
    expect(text).toContain('Furthest turn value seen, left / right: -0.220 / 0.310');
    expect(text).toContain('head_left 1, head_right 1');
    expect(text).toContain('Points used: ears 3, eyes 1');
    expect(text).toContain('Frames with head tracking lost: 1');
    expect(text).toContain('Lowest head confidence: 0.60');
  });

  it('ignores frames before the still reading and resets', () => {
    const log = createHeadDiagnosticsLog();
    log.add(head({ status: 'calibrating', yaw: 0.5 }), 'calibrating');
    expect(log.lines('low').join('\n')).toContain('Frames read with a still reading: 0');
    log.add(head({ yaw: 0.3, classification: 'head_right' }), 'cue');
    log.reset();
    expect(log.lines('low').join('\n')).toContain('Furthest turn value seen, left / right: 0.000 / 0.000');
  });
});
