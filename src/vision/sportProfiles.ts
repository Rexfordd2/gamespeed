import type { SportType } from '../config/sports';
import type { BallKind, MoveAnswer, VisionDrillId } from './types';

/**
 * How each sport plays in Sport Vision: its ball, how far and how fast balls
 * come, what the four body moves mean in that sport, and the scenarios for
 * each drill. Times are warm-up speeds at Game level, a little slower than the
 * real thing on purpose, and scale with the level.
 */

export interface IncomingVariant {
  name: string;
  /** Release distance in metres. */
  startZ: number;
  durationMs: number;
  /** Extra height at the middle of the flight (gravity arc), metres. */
  arc: number;
  /** Release height, metres from eye level. */
  releaseY: number;
  ball?: BallKind;
}

export interface RiseVariant {
  name: string;
  startZ: number;
  durationMs: number;
  /** Highest point of the flight, metres above eye level. */
  apexY: number;
  releaseY: number;
  /** Catch height for a high ball (jump) and a low ball (squat). */
  highY: number;
  lowY: number;
  /** Low balls bounce once before the catch (short hop, dig, bounce pass). */
  lowBounces: boolean;
}

export interface CurveVariant {
  name: string;
  /** side: breaks left or right. height: breaks up or down (touch only). */
  axis: 'side' | 'height';
  startZ: number;
  durationMs: number;
  /** Size of the break in metres at the contact plane. */
  breakM: number;
  /** Float or knuckle: side-to-side wobble instead of a clean bend. */
  wobble?: boolean;
  ball?: BallKind;
}

export interface SwingVariant {
  name: string;
  /** What "go" means here, e.g. "Swing". */
  goLabel: string;
  /** What "no-go" means, e.g. "Take". */
  leaveLabel: string;
  zoneLabel: string;
  /** Zone on the contact plane in metres. */
  zone: { left: number; right: number; bottom: number; top: number };
  startZ: number;
  durationMs: number;
  /** No-go balls are fakes that stop short instead of missing the zone. */
  fakes?: boolean;
  ball?: BallKind;
}

export interface SportVisionProfile {
  sport: SportType;
  ball: BallKind;
  /** The second ball some scenarios use (softball, pickleball). */
  altBall?: BallKind;
  /** What each body move is called in this sport. */
  moves: Record<MoveAnswer, string>;
  /** What a tap is, e.g. "Swing", "Catch". */
  tapVerb: string;
  floorY: number;
  incoming: IncomingVariant[];
  riseDrop: RiseVariant[];
  bigCurve: CurveVariant[];
  blackout: { name: string; startZ: number; durationMs: number; bendM: number }[];
  swingTake: SwingVariant[];
  spinRead: { name: string; startZ: number; durationMs: number; markerLabel: string }[];
  firstToArrive: { name: string; nearZ: number; farZ: number; durationMs: number };
  ballTracker: { name: string; count: number };
  /** Drill order for this sport's warm-up circuit. */
  warmup: VisionDrillId[];
}

const BASEBALL: SportVisionProfile = {
  sport: 'baseball_softball',
  ball: 'baseball',
  altBall: 'softball',
  moves: { left: 'Step to it, left', right: 'Step to it, right', up: 'Jump for the high one', down: 'Drop for the short hop' },
  tapVerb: 'Swing',
  floorY: -1.5,
  incoming: [
    { name: 'Fastball', startZ: 16, durationMs: 650, arc: 0.05, releaseY: 0.25 },
    { name: 'Changeup', startZ: 16, durationMs: 900, arc: 0.15, releaseY: 0.25 },
    { name: 'Softball windmill', startZ: 12.5, durationMs: 620, arc: 0.03, releaseY: -0.45, ball: 'softball' },
  ],
  riseDrop: [
    { name: 'Pop fly or short hop', startZ: 22, durationMs: 1600, apexY: 4, releaseY: -0.6, highY: 0.3, lowY: -0.45, lowBounces: true },
  ],
  bigCurve: [
    { name: 'Slider', axis: 'side', startZ: 16, durationMs: 800, breakM: 0.32 },
    { name: 'Curveball', axis: 'height', startZ: 16, durationMs: 900, breakM: 0.38 },
    { name: 'Rise ball', axis: 'height', startZ: 12.5, durationMs: 700, breakM: 0.3, ball: 'softball' },
    { name: 'Knuckleball', axis: 'side', startZ: 16, durationMs: 1000, breakM: 0.26, wobble: true },
  ],
  blackout: [{ name: 'Pitch read off the hand', startZ: 16, durationMs: 800, bendM: 0.25 }],
  swingTake: [
    {
      name: 'Swing or take',
      goLabel: 'Swing',
      leaveLabel: 'Take',
      zoneLabel: 'Strike zone',
      zone: { left: -0.2, right: 0.2, bottom: -0.32, top: 0.18 },
      startZ: 16,
      durationMs: 750,
    },
  ],
  spinRead: [{ name: 'Seam read', startZ: 16, durationMs: 850, markerLabel: 'seam colour' }],
  firstToArrive: { name: 'Two throws in: which is first?', nearZ: 9, farZ: 20, durationMs: 1000 },
  ballTracker: { name: 'Track the balls in play', count: 6 },
  warmup: ['incoming', 'spinRead', 'bigCurve', 'swingTake'],
};

const SOCCER: SportVisionProfile = {
  sport: 'soccer',
  ball: 'soccer',
  moves: { left: 'Dive or step left', right: 'Dive or step right', up: 'Jump to head it', down: 'Get low to trap it' },
  tapVerb: 'Strike',
  floorY: -1.5,
  incoming: [
    { name: 'Driven cross to volley', startZ: 20, durationMs: 1000, arc: 0.4, releaseY: -1.2 },
    { name: 'Driven pass', startZ: 14, durationMs: 900, arc: 0.05, releaseY: -1.3 },
  ],
  riseDrop: [
    { name: 'High ball or skipping ball', startZ: 26, durationMs: 1700, apexY: 5, releaseY: -1.3, highY: 0.35, lowY: -0.45, lowBounces: true },
  ],
  bigCurve: [
    { name: 'Free kick bend', axis: 'side', startZ: 20, durationMs: 1100, breakM: 0.4 },
    { name: 'Knuckle shot', axis: 'side', startZ: 20, durationMs: 1000, breakM: 0.28, wobble: true },
    { name: 'Dipping shot', axis: 'height', startZ: 22, durationMs: 1100, breakM: 0.4 },
  ],
  blackout: [{ name: 'Shot through traffic', startZ: 18, durationMs: 950, bendM: 0.3 }],
  swingTake: [
    {
      name: 'Save it or leave it',
      goLabel: 'Save',
      leaveLabel: 'Leave',
      zoneLabel: 'Goal frame',
      zone: { left: -0.36, right: 0.36, bottom: -0.42, top: 0.2 },
      startZ: 18,
      durationMs: 900,
    },
  ],
  spinRead: [{ name: 'Panel read', startZ: 18, durationMs: 1000, markerLabel: 'panel colour' }],
  firstToArrive: { name: 'Two passes in: which is first?', nearZ: 8, farZ: 20, durationMs: 1200 },
  ballTracker: { name: 'Track the loose balls', count: 6 },
  warmup: ['ballTracker', 'incoming', 'bigCurve', 'blackout'],
};

const FOOTBALL: SportVisionProfile = {
  sport: 'football',
  ball: 'football',
  moves: { left: 'Break left', right: 'Break right', up: 'High-point it', down: 'Scoop it low' },
  tapVerb: 'Catch',
  floorY: -1.5,
  incoming: [
    { name: 'Bullet on a slant', startZ: 14, durationMs: 800, arc: 0.15, releaseY: 0.3 },
    { name: 'Deep ball over the shoulder', startZ: 30, durationMs: 1600, arc: 2.2, releaseY: 0.4 },
  ],
  riseDrop: [
    { name: 'Punt or low squib', startZ: 30, durationMs: 1900, apexY: 7, releaseY: -1.2, highY: 0.3, lowY: -0.45, lowBounces: true },
  ],
  bigCurve: [
    { name: 'Ball fading in the wind', axis: 'side', startZ: 22, durationMs: 1300, breakM: 0.36 },
    { name: 'Wobbly throw', axis: 'side', startZ: 18, durationMs: 1200, breakM: 0.25, wobble: true },
  ],
  blackout: [{ name: 'Pass over the linebacker', startZ: 16, durationMs: 1000, bendM: 0.2 }],
  swingTake: [
    {
      name: 'Catchable or overthrown',
      goLabel: 'Catch',
      leaveLabel: 'Let it go',
      zoneLabel: 'Catch radius',
      zone: { left: -0.3, right: 0.3, bottom: -0.3, top: 0.3 },
      startZ: 16,
      durationMs: 950,
    },
  ],
  spinRead: [{ name: 'Read the spiral', startZ: 16, durationMs: 1000, markerLabel: 'stripe colour' }],
  firstToArrive: { name: 'Two throws in: which is first?', nearZ: 9, farZ: 22, durationMs: 1200 },
  ballTracker: { name: 'Track the moving targets', count: 6 },
  warmup: ['incoming', 'riseDrop', 'blackout', 'swingTake'],
};

const VOLLEYBALL: SportVisionProfile = {
  sport: 'volleyball',
  ball: 'volleyball',
  moves: { left: 'Shuffle left', right: 'Shuffle right', up: 'Jump to block', down: 'Drop to dig' },
  tapVerb: 'Pass',
  floorY: -1.5,
  incoming: [
    { name: 'Serve receive', startZ: 15, durationMs: 1000, arc: 0.6, releaseY: 0.8 },
    { name: 'Hard driven attack', startZ: 7, durationMs: 550, arc: -0.1, releaseY: 1.2 },
  ],
  riseDrop: [
    { name: 'Set to attack or dig', startZ: 6, durationMs: 1400, apexY: 3, releaseY: -0.6, highY: 0.35, lowY: -0.45, lowBounces: false },
  ],
  bigCurve: [
    { name: 'Float serve', axis: 'side', startZ: 15, durationMs: 1200, breakM: 0.3, wobble: true },
    { name: 'Topspin serve dip', axis: 'height', startZ: 15, durationMs: 950, breakM: 0.36 },
  ],
  blackout: [{ name: 'Serve through the screen', startZ: 15, durationMs: 1050, bendM: 0.25 }],
  swingTake: [
    {
      name: 'In or out',
      goLabel: 'Play it',
      leaveLabel: 'Let it go',
      zoneLabel: 'Court',
      zone: { left: -0.34, right: 0.34, bottom: -0.45, top: 0.1 },
      startZ: 15,
      durationMs: 1000,
    },
  ],
  spinRead: [{ name: 'Read the serve spin', startZ: 15, durationMs: 1050, markerLabel: 'panel colour' }],
  firstToArrive: { name: 'Two balls in: which is first?', nearZ: 6, farZ: 15, durationMs: 1100 },
  ballTracker: { name: 'Track the attackers', count: 6 },
  warmup: ['incoming', 'bigCurve', 'riseDrop', 'swingTake'],
};

const BOXING: SportVisionProfile = {
  sport: 'boxing',
  ball: 'glove',
  moves: { left: 'Slip left', right: 'Slip right', up: 'Step back tall', down: 'Roll under' },
  tapVerb: 'Counter',
  floorY: -1.5,
  incoming: [
    { name: 'Jab', startZ: 2.2, durationMs: 420, arc: 0, releaseY: 0.05 },
    { name: 'Straight right', startZ: 2.4, durationMs: 480, arc: 0.02, releaseY: 0.1 },
  ],
  riseDrop: [
    { name: 'Uppercut or overhand', startZ: 2.0, durationMs: 520, apexY: 0.5, releaseY: -0.5, highY: 0.25, lowY: -0.3, lowBounces: false },
  ],
  bigCurve: [{ name: 'Hook: which side?', axis: 'side', startZ: 2.2, durationMs: 520, breakM: 0.42 }],
  blackout: [{ name: 'Read the punch early', startZ: 2.3, durationMs: 480, bendM: 0.3 }],
  swingTake: [
    {
      name: 'Real punch or feint',
      goLabel: 'Defend',
      leaveLabel: 'Stay',
      zoneLabel: 'Your guard',
      zone: { left: -0.3, right: 0.3, bottom: -0.35, top: 0.3 },
      startZ: 2.3,
      durationMs: 480,
      fakes: true,
    },
  ],
  spinRead: [{ name: 'Call the pad colour', startZ: 2.4, durationMs: 520, markerLabel: 'glove colour' }],
  firstToArrive: { name: 'Two punches: which lands first?', nearZ: 1.8, farZ: 3.2, durationMs: 520 },
  ballTracker: { name: 'Track the pads', count: 5 },
  warmup: ['spinRead', 'incoming', 'bigCurve', 'swingTake'],
};

const RACQUET: SportVisionProfile = {
  sport: 'racquet',
  ball: 'tennis',
  altBall: 'pickleball',
  moves: { left: 'Backhand side', right: 'Forehand side', up: 'Jump for the overhead', down: 'Get low for the dink' },
  tapVerb: 'Hit',
  floorY: -1.5,
  incoming: [
    { name: 'Return the serve', startZ: 22, durationMs: 900, arc: 0.5, releaseY: 1.4 },
    { name: 'Volley at the net', startZ: 9, durationMs: 600, arc: 0.1, releaseY: -0.2 },
    { name: 'Pickleball drive', startZ: 12, durationMs: 750, arc: 0.15, releaseY: -0.4, ball: 'pickleball' },
  ],
  riseDrop: [
    { name: 'Lob or drop shot', startZ: 18, durationMs: 1600, apexY: 4, releaseY: -0.6, highY: 0.35, lowY: -0.45, lowBounces: true },
  ],
  bigCurve: [
    { name: 'Slice that skids away', axis: 'side', startZ: 20, durationMs: 1000, breakM: 0.36 },
    { name: 'Kick serve jump', axis: 'height', startZ: 22, durationMs: 1000, breakM: 0.34 },
  ],
  blackout: [{ name: 'Read it off the racquet', startZ: 20, durationMs: 900, bendM: 0.3 }],
  swingTake: [
    {
      name: 'In or out',
      goLabel: 'Hit',
      leaveLabel: 'Leave it',
      zoneLabel: 'Court lines',
      zone: { left: -0.34, right: 0.34, bottom: -0.45, top: 0.12 },
      startZ: 20,
      durationMs: 900,
    },
  ],
  spinRead: [{ name: 'Read the spin', startZ: 20, durationMs: 950, markerLabel: 'seam colour' }],
  firstToArrive: { name: 'Two shots in: which is first?', nearZ: 9, farZ: 22, durationMs: 1000 },
  ballTracker: { name: 'Track the balls on court', count: 6 },
  warmup: ['incoming', 'bigCurve', 'spinRead', 'swingTake'],
};

const BASKETBALL: SportVisionProfile = {
  sport: 'basketball',
  ball: 'basketball',
  moves: { left: 'Close out left', right: 'Close out right', up: 'Go up for the rebound', down: 'Get low for the bounce pass' },
  tapVerb: 'Catch',
  floorY: -1.5,
  incoming: [
    { name: 'Chest pass', startZ: 7, durationMs: 650, arc: 0.1, releaseY: -0.2 },
    { name: 'Skip pass across the court', startZ: 12, durationMs: 1050, arc: 1.0, releaseY: 0.2 },
  ],
  riseDrop: [
    { name: 'Rebound or bounce pass', startZ: 6, durationMs: 1300, apexY: 2.5, releaseY: 0.8, highY: 0.35, lowY: -0.45, lowBounces: true },
  ],
  bigCurve: [{ name: 'Pass that drifts in the lane', axis: 'side', startZ: 9, durationMs: 850, breakM: 0.34 }],
  blackout: [{ name: 'Pass through traffic', startZ: 9, durationMs: 800, bendM: 0.28 }],
  swingTake: [
    {
      name: 'Real pass or fake',
      goLabel: 'Catch',
      leaveLabel: 'Stay home',
      zoneLabel: 'Your hands',
      zone: { left: -0.3, right: 0.3, bottom: -0.3, top: 0.25 },
      startZ: 8,
      durationMs: 750,
      fakes: true,
    },
  ],
  spinRead: [{ name: 'Read the call on the ball', startZ: 9, durationMs: 850, markerLabel: 'colour' }],
  firstToArrive: { name: 'Two passes in: which is first?', nearZ: 5, farZ: 12, durationMs: 900 },
  ballTracker: { name: 'Track the cutters', count: 7 },
  warmup: ['ballTracker', 'incoming', 'riseDrop', 'firstToArrive'],
};

export const SPORT_VISION_PROFILES: Record<SportType, SportVisionProfile> = {
  baseball_softball: BASEBALL,
  soccer: SOCCER,
  football: FOOTBALL,
  volleyball: VOLLEYBALL,
  boxing: BOXING,
  racquet: RACQUET,
  basketball: BASKETBALL,
};

export const getSportVisionProfile = (sport: SportType): SportVisionProfile =>
  SPORT_VISION_PROFILES[sport] ?? SOCCER;

/** The sport's scenario names for a drill, for the setup screen. */
export const scenarioNames = (sport: SportType, drill: VisionDrillId): string[] => {
  const profile = getSportVisionProfile(sport);
  switch (drill) {
    case 'firstToArrive':
      return [profile.firstToArrive.name];
    case 'ballTracker':
      return [profile.ballTracker.name];
    default:
      return profile[drill].map(variant => variant.name);
  }
};
