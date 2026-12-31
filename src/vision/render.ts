import type { SportType } from '../config/sports';
import { drawBall, SCENE_COLORS } from './ballArt';
import { projectToScreen, sampleFlight, type FlightSample, type Viewport } from './flight';
import { CONTACT_Z } from './scenarios';
import type { VisionSessionSnapshot } from './session';
import { trackerDepth, trackerPosition } from './tracker';
import type { TrialBall, VisionInput, VisionTrial } from './types';

/** Balls are drawn a little past the contact plane so a late tap still sees the ball. */
const DRAW_PAST_U = 1.18;

export interface BallFrame {
  index: number;
  x: number;
  y: number;
  radius: number;
  alpha: number;
  spin: number;
  markerVisible: boolean;
}

/** Is the colour band showing at this point in the flight? */
export const markerShowing = (trial: VisionTrial, u: number, spin: number): boolean => {
  if (!trial.balls[0]?.marker) return false;
  switch (trial.markerMode) {
    case 'spin':
      // Only on the half turn when the band faces you.
      return Math.cos(spin) > 0;
    case 'brief':
      return u >= 0.35 && u <= 0.5;
    case 'always':
    default:
      return true;
  }
};

const ballSample = (ball: TrialBall, u: number): FlightSample => sampleFlight(ball.flight, u);

/** Where each ball is drawn at this moment, or nothing when it is not in the air or is hidden. */
export const ballsAt = (snapshot: VisionSessionSnapshot, nowMs: number, viewport: Viewport): BallFrame[] => {
  const trial = snapshot.trial;
  if (!trial || trial.response.kind === 'track') return [];
  if (snapshot.phase !== 'flight' && snapshot.phase !== 'feedback') return [];
  const frames: BallFrame[] = [];
  trial.balls.forEach((ball, index) => {
    const timing = snapshot.balls[index];
    if (!timing || nowMs < timing.launchAt) return;
    const u = (nowMs - timing.launchAt) / Math.max(1, ball.flight.durationMs);
    if (u > DRAW_PAST_U) return;
    // Blackout: the ball is gone once it hides, until the answer is shown.
    if (snapshot.hideAt !== null && index === 0 && nowMs >= snapshot.hideAt && snapshot.phase === 'flight') return;
    const sample = ballSample(ball, u);
    const screen = projectToScreen(sample, ball.flight.radiusM, viewport);
    let alpha = u <= 1 ? 1 : Math.max(0, 1 - (u - 1) / (DRAW_PAST_U - 1));
    // A fake is pulled back: it fades as it reaches its stop point.
    if (trial.fake && u > 0.85) alpha = Math.max(0, 1 - (u - 0.85) / 0.2);
    if (alpha <= 0) return;
    const spin = ball.flight.spinTurns * Math.PI * 2 * Math.min(u, 1.2);
    frames.push({
      index,
      x: screen.x,
      y: screen.y,
      radius: screen.radius,
      alpha,
      spin,
      markerVisible: markerShowing(trial, u, spin),
    });
  });
  return frames;
};

export interface TrackerFrame {
  index: number;
  x: number;
  y: number;
  radius: number;
  glow: boolean;
}

export const trackerBallsAt = (snapshot: VisionSessionSnapshot, nowMs: number, viewport: Viewport): TrackerFrame[] => {
  const trial = snapshot.trial;
  const setup = trial?.tracker;
  if (!trial || !setup || trial.response.kind !== 'track') return [];
  const phase = snapshot.phase;
  if (phase !== 'highlight' && phase !== 'tracking' && phase !== 'select' && phase !== 'feedback') return [];
  const moved =
    phase === 'highlight' || snapshot.moveStartAt === null
      ? 0
      : phase === 'tracking'
        ? nowMs - snapshot.moveStartAt
        : setup.moveMs;
  const targets = trial.response.targets;
  const scale = Math.min(viewport.width, viewport.height) / 1.2;
  return Array.from({ length: setup.count }, (_, index) => {
    const position = trackerPosition(setup, index, moved);
    const depth = trackerDepth(setup, index, moved);
    const glow =
      phase === 'highlight'
        ? targets.includes(index)
        : phase === 'select'
          ? snapshot.picks.includes(index)
          : phase === 'feedback'
            ? targets.includes(index)
            : false;
    return {
      index,
      x: position.x * viewport.width,
      y: position.y * viewport.height,
      radius: Math.max(18, (0.11 / depth) * scale),
      glow,
    };
  });
};

const drawBackground = (ctx: CanvasRenderingContext2D, sport: SportType, viewport: Viewport) => {
  const colors = SCENE_COLORS[sport];
  const horizon = viewport.height * 0.45;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, colors.sky[0]);
  sky.addColorStop(1, colors.sky[1]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, viewport.width, horizon);
  const floor = ctx.createLinearGradient(0, horizon, 0, viewport.height);
  floor.addColorStop(0, colors.floor[1]);
  floor.addColorStop(1, colors.floor[0]);
  ctx.fillStyle = floor;
  ctx.fillRect(0, horizon, viewport.width, viewport.height - horizon);
  // Lines on the ground that meet at the far end give the sense of distance.
  ctx.strokeStyle = colors.lines;
  ctx.lineWidth = 1;
  const centre = viewport.width / 2;
  for (let line = -4; line <= 4; line += 1) {
    ctx.beginPath();
    ctx.moveTo(centre + line * 6, horizon);
    ctx.lineTo(centre + line * viewport.width * 0.32, viewport.height);
    ctx.stroke();
  }
  for (const z of [2, 3.5, 6, 10, 18]) {
    const y = projectToScreen({ x: 0, y: -1.5, z }, 0, viewport).y;
    if (y <= horizon || y > viewport.height) continue;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(viewport.width, y);
    ctx.stroke();
  }
};

const drawZone = (ctx: CanvasRenderingContext2D, trial: VisionTrial, viewport: Viewport) => {
  const zone = trial.zone;
  if (!zone) return;
  const topLeft = projectToScreen({ x: zone.left, y: zone.top, z: CONTACT_Z }, 0, viewport);
  const bottomRight = projectToScreen({ x: zone.right, y: zone.bottom, z: CONTACT_Z }, 0, viewport);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y);
  ctx.restore();
};

const drawRing = (ctx: CanvasRenderingContext2D, trial: VisionTrial, viewport: Viewport) => {
  const ball = trial.balls[0];
  if (!ball || !trial.showRing || trial.response.kind !== 'timing') return;
  const end = projectToScreen(sampleFlight(ball.flight, 1), ball.flight.radiusM, viewport);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(end.x, end.y, end.radius * 1.08, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
};

/** Touch reads are answered by tapping a half of the screen, so the halves are shown. */
const drawHalves = (ctx: CanvasRenderingContext2D, trial: VisionTrial, viewport: Viewport, input: VisionInput) => {
  if (input !== 'touch' || trial.response.kind !== 'read') return;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.setLineDash([4, 8]);
  ctx.beginPath();
  if (trial.response.options.includes('left')) {
    ctx.moveTo(viewport.width / 2, 0);
    ctx.lineTo(viewport.width / 2, viewport.height);
  } else {
    ctx.moveTo(0, viewport.height * 0.45);
    ctx.lineTo(viewport.width, viewport.height * 0.45);
  }
  ctx.stroke();
  ctx.restore();
};

/** Blackout feedback: the true crossing point and the player's tap. */
const drawBlackoutAnswer = (ctx: CanvasRenderingContext2D, snapshot: VisionSessionSnapshot, viewport: Viewport) => {
  const trial = snapshot.trial;
  const ball = trial?.balls[0];
  if (!trial || !ball || trial.drill !== 'blackout' || snapshot.phase !== 'feedback') return;
  const end = projectToScreen(sampleFlight(ball.flight, 1), ball.flight.radiusM, viewport);
  ctx.save();
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(end.x, end.y, Math.max(10, end.radius), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
};

export interface RenderOptions {
  sport: SportType;
  input: VisionInput;
  /** Lower motion: no spin drawn. */
  reduceMotion?: boolean;
}

/** Draws one frame of the scene. Safe to call with no canvas context (it does nothing). */
export const renderVisionFrame = (
  ctx: CanvasRenderingContext2D | null,
  snapshot: VisionSessionSnapshot,
  nowMs: number,
  viewport: Viewport,
  options: RenderOptions,
) => {
  if (!ctx) return;
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  drawBackground(ctx, options.sport, viewport);
  const trial = snapshot.trial;
  if (!trial || snapshot.phase === 'done') return;

  if (trial.response.kind === 'track') {
    const kind = trial.tracker?.kind ?? 'tennis';
    for (const ball of trackerBallsAt(snapshot, nowMs, viewport)) {
      drawBall(ctx, kind, ball.x, ball.y, ball.radius, {
        spin: options.reduceMotion ? 0 : nowMs / 400 + ball.index,
        glow: ball.glow ? '#facc15' : null,
      });
      if (ball.glow) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, ball.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    return;
  }

  drawZone(ctx, trial, viewport);
  drawHalves(ctx, trial, viewport, options.input);
  drawRing(ctx, trial, viewport);
  // Far balls first, so a near ball is drawn over a far one.
  const balls = ballsAt(snapshot, nowMs, viewport).sort((a, b) => a.radius - b.radius);
  for (const frame of balls) {
    const ball = trial.balls[frame.index];
    drawBall(ctx, ball.kind, frame.x, frame.y, frame.radius, {
      spin: options.reduceMotion ? 0 : frame.spin,
      alpha: frame.alpha,
      marker: ball.marker,
      markerVisible: frame.markerVisible,
    });
  }
  drawBlackoutAnswer(ctx, snapshot, viewport);

  const tap = snapshot.lastTap;
  if (tap && nowMs - tap.at < 350) {
    ctx.save();
    ctx.globalAlpha = 1 - (nowMs - tap.at) / 350;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tap.x, tap.y, 14 + (nowMs - tap.at) / 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
};
