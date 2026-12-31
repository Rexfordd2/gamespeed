import type { Point2 } from './flight';
import type { TrackerSetup } from './types';

/** Balls stay inside this part of the screen box. */
export const TRACKER_BOX = { min: 0.08, max: 0.92 };

const reflect = (value: number, min: number, max: number) => {
  const span = max - min;
  const cycle = 2 * span;
  let offset = (value - min) % cycle;
  if (offset < 0) offset += cycle;
  return offset <= span ? min + offset : max - (offset - span);
};

/** Where tracker ball `index` is, `movedMs` into the moving phase (0 to 1 box units). */
export const trackerPosition = (setup: TrackerSetup, index: number, movedMs: number): Point2 => {
  const start = setup.starts[index];
  const velocity = setup.velocities[index];
  const t = Math.max(0, Math.min(movedMs, setup.moveMs)) / 1000;
  return {
    x: reflect(start.x + velocity.x * t, TRACKER_BOX.min, TRACKER_BOX.max),
    y: reflect(start.y + velocity.y * t, TRACKER_BOX.min, TRACKER_BOX.max),
  };
};

/** Distance in metres, so balls grow and shrink as they move nearer and farther. */
export const trackerDepth = (setup: TrackerSetup, index: number, movedMs: number): number => {
  const [base, swing, phase] = setup.depth[index];
  const t = Math.max(0, Math.min(movedMs, setup.moveMs)) / 1000;
  return base + swing * Math.sin(phase + t * 0.9);
};
