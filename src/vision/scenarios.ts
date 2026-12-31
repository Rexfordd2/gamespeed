import type { SportType } from '../config/sports';
import { bounceSegments, singleSegment, type Flight, type Point2 } from './flight';
import { BODY_VISION_DRILLS, VISION_DRILL_BY_ID, WARMUP_TRIALS_PER_DRILL, drillSupportsInput } from './drills';
import { between, createRandom, pick, shuffle, type Random } from './random';
import { getSportVisionProfile, type SportVisionProfile } from './sportProfiles';
import {
  MARKER_COLORS,
  type BallKind,
  type MoveAnswer,
  type TrialBall,
  type VisionDrillId,
  type VisionInput,
  type VisionLevel,
  type VisionProgramId,
  type VisionTrial,
} from './types';

/** Contact plane distance in metres: about where your hands meet the ball. */
export const CONTACT_Z = 0.9;
/** Ball radii in metres. */
export const BALL_RADIUS_M: Record<BallKind, number> = {
  soccer: 0.11,
  football: 0.085,
  volleyball: 0.105,
  basketball: 0.12,
  baseball: 0.037,
  softball: 0.048,
  tennis: 0.034,
  pickleball: 0.037,
  glove: 0.1,
};

const SPEED_BY_LEVEL: Record<VisionLevel, number> = { 1: 1.35, 2: 1, 3: 0.8 };
const BLACKOUT_HIDE_BY_LEVEL: Record<VisionLevel, number> = { 1: 0.62, 2: 0.5, 3: 0.38 };
const BREAK_BY_LEVEL: Record<VisionLevel, number> = { 1: 1.2, 2: 1, 3: 0.82 };
/** Smallest gap between arrivals in First to Arrive. */
const ARRIVAL_GAP_BY_LEVEL: Record<VisionLevel, number> = { 1: 240, 2: 160, 3: 100 };
const TRACKER_BY_LEVEL: Record<VisionLevel, { targets: number; moveMs: number; speed: number }> = {
  1: { targets: 2, moveMs: 5000, speed: 0.2 },
  2: { targets: 3, moveMs: 6000, speed: 0.28 },
  3: { targets: 3, moveMs: 7000, speed: 0.36 },
};

interface TrialContext {
  profile: SportVisionProfile;
  level: VisionLevel;
  input: VisionInput;
  random: Random;
  index: number;
}

const durationFor = (context: TrialContext, baseMs: number) =>
  Math.round(baseMs * SPEED_BY_LEVEL[context.level] * between(context.random, 0.93, 1.07));

const spinFor = (random: Random, durationMs: number) => between(random, 1.5, 4) * (durationMs / 1000);

const foreperiod = (random: Random) => Math.round(between(random, 600, 1400));

const sideOf = (x: number): MoveAnswer => (x < 0 ? 'left' : 'right');

const makeFlight = (
  kind: BallKind,
  startZ: number,
  durationMs: number,
  segments: Flight['segments'],
  random: Random,
  extra: Partial<Flight> = {},
): Flight => ({
  durationMs,
  startZ,
  endZ: CONTACT_Z,
  segments,
  radiusM: BALL_RADIUS_M[kind],
  spinTurns: spinFor(random, durationMs),
  drag: 0.15,
  ...extra,
});

/** A gravity arc from release to the contact point: the control sits above the midpoint. */
const arcTo = (from: Point2, to: Point2, arc: number): Flight['segments'] =>
  singleSegment(from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 2 * arc }, to);

const releasePoint = (random: Random, releaseY: number, startZ: number): Point2 => ({
  // A release a little off centre, scaled with distance so far balls are not off screen.
  x: between(random, -0.04, 0.04) * startZ,
  y: releaseY,
});

const trialId = (drill: VisionDrillId, index: number) => `${drill}-${index + 1}`;

const ballFor = (profile: SportVisionProfile, variantBall?: BallKind) => variantBall ?? profile.ball;

const incomingTrial = (context: TrialContext): VisionTrial => {
  const { profile, random } = context;
  const variant = pick(random, profile.incoming);
  const kind = ballFor(profile, variant.ball);
  const side = random() < 0.5 ? -1 : 1;
  const to = { x: side * between(random, 0.1, 0.3), y: between(random, -0.25, 0.18) };
  const durationMs = durationFor(context, variant.durationMs);
  const flight = makeFlight(kind, variant.startZ, durationMs, arcTo(releasePoint(random, variant.releaseY, variant.startZ), to, variant.arc), random);
  return {
    id: trialId('incoming', context.index),
    drill: 'incoming',
    sport: profile.sport,
    scenario: variant.name,
    instruction: context.input === 'body' ? `${profile.moves.left} or ${profile.moves.right.toLowerCase()} as it arrives` : `${profile.tapVerb} it as it reaches you`,
    balls: [{ flight, kind, delayMs: 0 }],
    response: { kind: 'timing', bodyAnswer: sideOf(to.x) },
    foreperiodMs: foreperiod(random),
    showRing: context.level < 3,
  };
};

const riseDropTrial = (context: TrialContext): VisionTrial => {
  const { profile, random } = context;
  const variant = pick(random, profile.riseDrop);
  const kind = profile.ball;
  const high = random() < 0.5;
  const durationMs = durationFor(context, variant.durationMs);
  const from = releasePoint(random, variant.releaseY, variant.startZ);
  const x = between(random, -0.15, 0.15);
  let segments: Flight['segments'];
  let to: Point2;
  if (high) {
    to = { x, y: variant.highY };
    // Control twice the apex so the curve's highest point reaches about apexY.
    segments = singleSegment(from, { x: (from.x + x) / 2, y: 2 * variant.apexY - (from.y + to.y) / 2 }, to);
  } else {
    to = { x, y: variant.lowY };
    segments = variant.lowBounces
      ? bounceSegments(from, profile.floorY, x * 1.6, 0.72, to, Math.max(0.5, variant.apexY * 0.25))
      : singleSegment(from, { x: (from.x + x) / 2, y: variant.apexY * 0.7 }, to);
  }
  const flight = makeFlight(kind, variant.startZ, durationMs, segments, random, { drag: 0.05 });
  return {
    id: trialId('riseDrop', context.index),
    drill: 'riseDrop',
    sport: profile.sport,
    scenario: `${variant.name}: ${high ? 'high' : 'low'}`,
    instruction:
      context.input === 'body' ? `${profile.moves.up} or ${profile.moves.down.toLowerCase()}, timed to the catch` : `Follow it, then ${profile.tapVerb.toLowerCase()} it as it drops in`,
    balls: [{ flight, kind, delayMs: 0 }],
    response: { kind: 'timing', bodyAnswer: high ? 'up' : 'down' },
    foreperiodMs: foreperiod(random),
    showRing: context.level < 3,
  };
};

const bigCurveTrial = (context: TrialContext): VisionTrial => {
  const { profile, random, level } = context;
  const variants = context.input === 'body' ? profile.bigCurve.filter(variant => variant.axis === 'side') : profile.bigCurve;
  const variant = pick(random, variants);
  const kind = ballFor(profile, variant.ball);
  const durationMs = durationFor(context, variant.durationMs);
  const breakM = variant.breakM * BREAK_BY_LEVEL[level];
  const from = releasePoint(random, variant.axis === 'height' ? 0.05 : between(random, -0.2, 0.3), variant.startZ);
  const direction = random() < 0.5 ? -1 : 1;
  let to: Point2;
  let control: Point2;
  let answer: MoveAnswer;
  let options: MoveAnswer[];
  if (variant.axis === 'side') {
    to = { x: direction * between(random, 0.18, 0.3), y: between(random, -0.2, 0.12) };
    // The ball heads the other way first, then bends back across.
    control = { x: to.x - 2 * breakM * direction, y: (from.y + to.y) / 2 + 0.1 };
    answer = direction < 0 ? 'left' : 'right';
    options = ['left', 'right'];
  } else {
    to = { x: between(random, -0.1, 0.1), y: direction > 0 ? between(random, 0.12, 0.24) : between(random, -0.36, -0.22) };
    control = { x: (from.x + to.x) / 2, y: to.y - 2 * breakM * direction };
    answer = direction > 0 ? 'up' : 'down';
    options = ['up', 'down'];
  }
  const wobble = variant.wobble ? { amplitude: between(random, 0.05, 0.1), cycles: between(random, 1.5, 2.5) } : undefined;
  const flight = makeFlight(kind, variant.startZ, durationMs, singleSegment(from, control, to), random, {
    wobble,
    spinTurns: variant.wobble ? 0.3 : spinFor(random, durationMs) * 2,
  });
  return {
    id: trialId('bigCurve', context.index),
    drill: 'bigCurve',
    sport: profile.sport,
    scenario: variant.name,
    instruction: variant.axis === 'side' ? 'Call the side it finishes on' : 'Call high or low before it gets there',
    balls: [{ flight, kind, delayMs: 0 }],
    response: { kind: 'read', answer, options },
    foreperiodMs: foreperiod(random),
    showRing: false,
  };
};

const QUADRANT_POINTS: Record<MoveAnswer, (random: Random) => Point2> = {
  left: random => ({ x: -between(random, 0.24, 0.32), y: between(random, -0.08, 0.08) }),
  right: random => ({ x: between(random, 0.24, 0.32), y: between(random, -0.08, 0.08) }),
  up: random => ({ x: between(random, -0.07, 0.07), y: between(random, 0.22, 0.3) }),
  down: random => ({ x: between(random, -0.07, 0.07), y: -between(random, 0.3, 0.38) }),
};

const blackoutTrial = (context: TrialContext): VisionTrial => {
  const { profile, random, level } = context;
  const variant = pick(random, profile.blackout);
  const kind = profile.ball;
  const durationMs = durationFor(context, variant.durationMs);
  const answer = pick(random, ['left', 'right', 'up', 'down'] as const);
  const to = context.input === 'body' ? QUADRANT_POINTS[answer](random) : { x: between(random, -0.32, 0.32), y: between(random, -0.36, 0.26) };
  const from = releasePoint(random, between(random, -0.2, 0.4), variant.startZ);
  const bend = between(random, -variant.bendM, variant.bendM);
  const control = { x: (from.x + to.x) / 2 + bend, y: (from.y + to.y) / 2 + 0.15 };
  const flight = makeFlight(kind, variant.startZ, durationMs, singleSegment(from, control, to), random);
  return {
    id: trialId('blackout', context.index),
    drill: 'blackout',
    sport: profile.sport,
    scenario: variant.name,
    instruction: context.input === 'body' ? 'When it vanishes, go where it is heading' : 'When it vanishes, tap where it will cross',
    balls: [{ flight, kind, delayMs: 0 }],
    response: { kind: 'predict', answer },
    foreperiodMs: foreperiod(random),
    hideAfterU: BLACKOUT_HIDE_BY_LEVEL[level] + between(random, -0.04, 0.04),
    showRing: false,
  };
};

const swingTakeTrial = (context: TrialContext): VisionTrial => {
  const { profile, random } = context;
  const variant = pick(random, profile.swingTake);
  const kind = ballFor(profile, variant.ball);
  const durationMs = durationFor(context, variant.durationMs);
  const zone = variant.zone;
  const go = random() < 0.55;
  const radius = BALL_RADIUS_M[kind];
  const from = releasePoint(random, between(random, 0, 0.3), variant.startZ);
  let to: Point2;
  let fake = false;
  if (go) {
    to = {
      x: between(random, zone.left + radius, zone.right - radius),
      y: between(random, zone.bottom + radius, zone.top - radius),
    };
  } else if (variant.fakes && random() < 0.6) {
    fake = true;
    to = { x: between(random, zone.left * 0.5, zone.right * 0.5), y: between(random, zone.bottom * 0.5, zone.top * 0.5) };
  } else {
    // Out by 6 to 20 cm, on one of the four sides.
    const miss = between(random, 0.06, 0.2) + radius;
    const sideChoice = pick(random, ['left', 'right', 'top', 'bottom'] as const);
    to = {
      x: sideChoice === 'left' ? zone.left - miss : sideChoice === 'right' ? zone.right + miss : between(random, zone.left, zone.right),
      y: sideChoice === 'bottom' ? zone.bottom - miss : sideChoice === 'top' ? zone.top + miss : between(random, zone.bottom, zone.top),
    };
  }
  const control = { x: (from.x + to.x) / 2 + between(random, -0.15, 0.15), y: (from.y + to.y) / 2 + 0.1 };
  const flight = makeFlight(kind, variant.startZ, durationMs, singleSegment(from, control, to), random, fake
    ? // A fake comes about half way, then is pulled back.
      { endZ: variant.startZ - (variant.startZ - CONTACT_Z) * 0.45, durationMs: Math.round(durationMs * 0.6) }
    : {});
  return {
    id: trialId('swingTake', context.index),
    drill: 'swingTake',
    sport: profile.sport,
    scenario: `${variant.name}`,
    instruction: `${variant.goLabel} if it finishes in the ${variant.zoneLabel.toLowerCase()}. ${variant.leaveLabel} if not${variant.fakes ? ' or if it is a fake' : ''}.`,
    balls: [{ flight, kind, delayMs: 0 }],
    response: { kind: 'goNoGo', go },
    foreperiodMs: foreperiod(random),
    showRing: false,
    zone: { ...zone, label: variant.zoneLabel },
    fake,
  };
};

const spinReadTrial = (context: TrialContext): VisionTrial => {
  const { profile, random, level } = context;
  const variant = pick(random, profile.spinRead);
  const kind = profile.ball;
  const durationMs = durationFor(context, variant.durationMs);
  const marker = pick(random, MARKER_COLORS);
  const to = { x: between(random, -0.2, 0.2), y: between(random, -0.2, 0.15) };
  const flight = makeFlight(kind, variant.startZ, durationMs, arcTo(releasePoint(random, 0.1, variant.startZ), to, 0.1), random, {
    spinTurns: between(random, 3, 6) * (durationMs / 1000) * (level === 3 ? 1.6 : 1),
  });
  return {
    id: trialId('spinRead', context.index),
    drill: 'spinRead',
    sport: profile.sport,
    scenario: variant.name,
    instruction: `Spot the ${variant.markerLabel}`,
    balls: [{ flight, kind, delayMs: 0, marker }],
    response: { kind: 'color', answer: marker, options: MARKER_COLORS },
    foreperiodMs: foreperiod(random),
    showRing: false,
    markerMode: level === 1 ? 'always' : level === 2 ? 'spin' : 'brief',
  };
};

const firstToArriveTrial = (context: TrialContext): VisionTrial => {
  const { profile, random, level, input } = context;
  const setup = profile.firstToArrive;
  const count = input === 'body' || level === 1 ? 2 : random() < 0.5 ? 2 : 3;
  const xs = count === 2 ? [-0.26, 0.26] : [-0.3, 0, 0.3];
  const gap = ARRIVAL_GAP_BY_LEVEL[level];
  // Arrival order: the winner first, the others at least `gap` later.
  const winner = Math.floor(random() * count);
  const baseArrival = setup.durationMs * SPEED_BY_LEVEL[level];
  // Half the time the far ball wins, so size alone does not give it away.
  const farWins = random() < 0.5;
  const balls: TrialBall[] = xs.map((x, index) => {
    const arrival = index === winner ? baseArrival : baseArrival + gap + between(random, 0, gap);
    const isWinner = index === winner;
    const startZ = isWinner === farWins ? between(random, setup.farZ * 0.85, setup.farZ) : between(random, setup.nearZ, setup.nearZ * 1.3);
    const delayMs = Math.round(between(random, 0, 250));
    const durationMs = Math.max(250, Math.round(arrival - delayMs));
    const kind = profile.ball;
    const to = { x: x + between(random, -0.04, 0.04), y: between(random, -0.15, 0.1) };
    const flight = makeFlight(kind, startZ, durationMs, arcTo(releasePoint(random, 0, startZ), to, 0.08), random, { drag: 0 });
    return { flight, kind, delayMs };
  });
  const bodyAnswers: MoveAnswer[] | undefined = count === 2 ? ['left', 'right'] : undefined;
  return {
    id: trialId('firstToArrive', context.index),
    drill: 'firstToArrive',
    sport: profile.sport,
    scenario: setup.name,
    instruction: input === 'body' ? 'Lean toward the one that gets to you first' : 'Tap the one that gets to you first',
    balls,
    response: { kind: 'firstArrival', answerIndex: winner, bodyAnswers },
    foreperiodMs: foreperiod(random),
    showRing: false,
  };
};

const ballTrackerTrial = (context: TrialContext): VisionTrial => {
  const { profile, random, level } = context;
  const setup = TRACKER_BY_LEVEL[level];
  const count = profile.ballTracker.count + (level === 3 ? 1 : 0);
  const starts = Array.from({ length: count }, (_, index) => ({
    x: (index + 0.5) / count,
    y: between(random, 0.2, 0.8),
  }));
  const velocities = starts.map(() => {
    const angle = between(random, 0, Math.PI * 2);
    const speed = setup.speed * between(random, 0.8, 1.2);
    return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed };
  });
  const depth = starts.map(() => [between(random, 3, 5), between(random, 0.6, 1.4), between(random, 0, Math.PI * 2)] as [number, number, number]);
  const targets = shuffle(random, starts.map((_, index) => index)).slice(0, setup.targets).sort((a, b) => a - b);
  return {
    id: trialId('ballTracker', context.index),
    drill: 'ballTracker',
    sport: profile.sport,
    scenario: profile.ballTracker.name,
    instruction: `Follow the ${setup.targets} glowing balls`,
    balls: [],
    response: { kind: 'track', targets },
    foreperiodMs: 400,
    showRing: false,
    tracker: { count, kind: profile.ball, highlightMs: 1500, moveMs: setup.moveMs, starts, velocities, depth },
  };
};

const BUILDERS: Record<VisionDrillId, (context: TrialContext) => VisionTrial> = {
  incoming: incomingTrial,
  riseDrop: riseDropTrial,
  bigCurve: bigCurveTrial,
  blackout: blackoutTrial,
  swingTake: swingTakeTrial,
  spinRead: spinReadTrial,
  firstToArrive: firstToArriveTrial,
  ballTracker: ballTrackerTrial,
};

export interface BuildVisionSetOptions {
  sport: SportType;
  program: VisionProgramId;
  input: VisionInput;
  level: VisionLevel;
  seed: number;
  /** Overrides the drill's own set length (tests). */
  trials?: number;
}

/** The drills a program runs, in order, for this sport and input. */
export const programDrills = (sport: SportType, program: VisionProgramId, input: VisionInput): VisionDrillId[] => {
  if (program !== 'warmup') return drillSupportsInput(program, input) ? [program] : [];
  const profile = getSportVisionProfile(sport);
  const drills = profile.warmup.filter(drill => drillSupportsInput(drill, input));
  for (const extra of BODY_VISION_DRILLS) {
    if (drills.length >= 4) break;
    if (!drills.includes(extra)) drills.push(extra);
  }
  return drills;
};

/** Builds the trials for one set. The same options always give the same set. */
export const buildVisionSet = (options: BuildVisionSetOptions): VisionTrial[] => {
  const profile = getSportVisionProfile(options.sport);
  const random = createRandom(options.seed);
  const drills = programDrills(options.sport, options.program, options.input);
  const trials: VisionTrial[] = [];
  let index = 0;
  for (const drill of drills) {
    const count =
      options.trials ?? (options.program === 'warmup' ? (drill === 'ballTracker' ? 2 : WARMUP_TRIALS_PER_DRILL) : VISION_DRILL_BY_ID[drill].trialsPerSet);
    for (let n = 0; n < count; n += 1) {
      const trial = BUILDERS[drill]({ profile, level: options.level, input: options.input, random, index });
      trials.push({ ...trial, id: `${trial.id}` });
      index += 1;
    }
  }
  return trials;
};

export const buildVisionTrial = (
  drill: VisionDrillId,
  sport: SportType,
  input: VisionInput,
  level: VisionLevel,
  seed: number,
): VisionTrial => BUILDERS[drill]({ profile: getSportVisionProfile(sport), level, input, random: createRandom(seed), index: 0 });
