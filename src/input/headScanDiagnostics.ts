/**
 * Preview-only numbers about the head reading during one Scan Check, for the
 * copyable diagnostics report. They describe how the reader behaved (how still
 * the turn value stayed, how far turns went, which points it used), never the
 * points themselves. Memory only; nothing is stored or sent.
 */
import { HEAD_TUNING, type HeadClassification, type HeadSensitivity, type HeadTrackerState } from './headOrientation';
import type { ReactionSessionPhase } from './reactionSession';

const CLASSES: readonly HeadClassification[] = [
  'neutral',
  'between',
  'head_left',
  'head_right',
  'torso_rotation',
  'body_moved',
  'unstable',
];

export type HeadDiagnosticsLog = {
  add(head: HeadTrackerState, phase: ReactionSessionPhase): void;
  lines(sensitivity: HeadSensitivity): string[];
  reset(): void;
};

export function createHeadDiagnosticsLog(): HeadDiagnosticsLog {
  let frames = 0;
  let classes: Record<HeadClassification, number>;
  let sources = { ears: 0, eyes: 0 };
  let lost = 0;
  let stillAbs: number[] = [];
  let leftPeak = 0;
  let rightPeak = 0;
  let lowestConfidence = Infinity;
  const clear = () => {
    frames = 0;
    classes = Object.fromEntries(CLASSES.map(c => [c, 0])) as Record<HeadClassification, number>;
    sources = { ears: 0, eyes: 0 };
    lost = 0;
    stillAbs = [];
    leftPeak = 0;
    rightPeak = 0;
    lowestConfidence = Infinity;
  };
  clear();

  return {
    add(head, phase) {
      if (head.status !== 'ready') return;
      frames += 1;
      classes[head.classification] += 1;
      if (head.source) sources[head.source] += 1;
      if (head.trackingQuality === 'lost') lost += 1;
      if (head.confidence > 0) lowestConfidence = Math.min(lowestConfidence, head.confidence);
      const yaw = head.measures?.yaw;
      if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return;
      // Still: waiting for a cue with the head counted as in the middle.
      if ((phase === 'wait' || phase === 'center') && head.classification === 'neutral') {
        stillAbs.push(Math.abs(yaw));
        if (stillAbs.length > 3000) stillAbs.shift();
      }
      if (yaw < leftPeak) leftPeak = yaw;
      if (yaw > rightPeak) rightPeak = yaw;
    },
    lines(sensitivity) {
      const threshold = HEAD_TUNING.turnThreshold[sensitivity];
      const sorted = [...stillAbs].sort((a, b) => a - b);
      const p95 = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]! : NaN;
      const meanStill = sorted.length > 0 ? sorted.reduce((t, v) => t + v, 0) / sorted.length : NaN;
      const n = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : '-');
      return [
        'Head reading (Scan Check)',
        `Turn needed: ${threshold.toFixed(2)} (${sensitivity}); back in the middle within ${HEAD_TUNING.neutralBand.toFixed(2)}`,
        `Frames read with a still reading: ${frames}`,
        `Turn value while still, mean / p95 of size: ${n(meanStill)} / ${n(p95)} (${sorted.length} frames)`,
        `Furthest turn value seen, left / right: ${n(leftPeak)} / ${n(rightPeak)}`,
        `Classes: ${CLASSES.map(c => `${c} ${classes[c]}`).join(', ')}`,
        `Points used: ears ${sources.ears}, eyes ${sources.eyes}`,
        `Frames with head tracking lost: ${lost}`,
        `Lowest head confidence: ${Number.isFinite(lowestConfidence) ? lowestConfidence.toFixed(2) : '-'}`,
      ];
    },
    reset: clear,
  };
}
