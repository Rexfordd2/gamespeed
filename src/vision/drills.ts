import type { VisionDrillId, VisionInput, VisionLevel } from './types';

/**
 * The Sport Vision drills and the visual skill each one trains. The skill
 * names follow the sports vision literature: time to contact and coincidence
 * timing, smooth pursuit, anticipation from early ball flight (occlusion
 * training), go or no-go decisions, dynamic visual acuity, depth judgment and
 * multiple object tracking. These are practice drills for a warm-up; they are
 * not eye tests and make no medical claim.
 */
export interface VisionDrillInfo {
  id: VisionDrillId;
  name: string;
  skill: string;
  /** One line on what the drill builds, in plain words. */
  why: string;
  touchHowTo: string;
  /** Null when the drill is touch only. */
  bodyHowTo: string | null;
  trialsPerSet: number;
}

export const VISION_DRILLS: readonly VisionDrillInfo[] = [
  {
    id: 'incoming',
    name: 'Incoming Read',
    skill: 'Time to contact',
    why: 'The ball starts small and far away and grows as it comes in. You learn to judge the moment it gets to you.',
    touchHowTo: 'Tap the ball the moment it reaches you (when it fills the ring).',
    bodyHowTo: 'Lean or step to the side the ball arrives on, right as it gets to you.',
    trialsPerSet: 10,
  },
  {
    id: 'riseDrop',
    name: 'Rise and Drop',
    skill: 'Tracking a rising ball',
    why: 'Balls go up and come down: pop flies, punts, sets, lobs, rebounds. You follow the arc and time the catch.',
    touchHowTo: 'Follow the ball up and down. Tap it as it drops into you.',
    bodyHowTo: 'Jump for a high ball and squat for a low one, timed to the catch.',
    trialsPerSet: 10,
  },
  {
    id: 'bigCurve',
    name: 'Big Curve',
    skill: 'Reading the break',
    why: 'Curveballs, free kicks, slices and float serves start one way and finish another. Call the side before it gets there.',
    touchHowTo: 'Tap the side of the screen where the ball will finish, before it gets to you. Earlier correct calls score more.',
    bodyHowTo: 'Lean to the side the ball will finish on, before it gets to you.',
    trialsPerSet: 10,
  },
  {
    id: 'blackout',
    name: 'Blackout',
    skill: 'Anticipation',
    why: 'The ball disappears partway, like a screened shot. You predict where it will cross from its early flight.',
    touchHowTo: 'When the ball vanishes, tap where it will cross in front of you.',
    bodyHowTo: 'When the ball vanishes, move to where it is going: lean left or right, jump for high, squat for low.',
    trialsPerSet: 10,
  },
  {
    id: 'swingTake',
    name: 'Swing or Take',
    skill: 'Go or no-go decisions',
    why: 'Not every ball is yours. Commit to the good ones and leave the bad ones and the fakes.',
    touchHowTo: 'Tap if the ball will finish inside the zone. Do nothing if it will miss it or it is a fake.',
    bodyHowTo: 'Move if the ball will finish inside the zone. Stay still if it will miss it or it is a fake.',
    trialsPerSet: 12,
  },
  {
    id: 'spinRead',
    name: 'Spin Read',
    skill: 'Seeing detail on a moving ball',
    why: 'Hitters read seams and spin, keepers read the strike. Pick up the colour on a fast, spinning ball.',
    touchHowTo: 'Watch the colour on the spinning ball. Pick that colour after it passes.',
    bodyHowTo: null,
    trialsPerSet: 10,
  },
  {
    id: 'firstToArrive',
    name: 'First to Arrive',
    skill: 'Depth and speed judgment',
    why: 'Two or three balls come in at once from different distances and speeds. The biggest one is not always first.',
    touchHowTo: 'Tap the ball that will get to you first, before it arrives.',
    bodyHowTo: 'Lean toward the ball that will get to you first, before it arrives.',
    trialsPerSet: 10,
  },
  {
    id: 'ballTracker',
    name: 'Ball Tracker',
    skill: 'Tracking several moving things',
    why: 'Like watching players and the ball at once. Keep your eyes on the marked balls while they all move.',
    touchHowTo: 'Remember the glowing balls, follow them as they move, then tap them when they stop.',
    bodyHowTo: null,
    trialsPerSet: 5,
  },
];

export const VISION_DRILL_BY_ID: Record<VisionDrillId, VisionDrillInfo> = Object.fromEntries(
  VISION_DRILLS.map(drill => [drill.id, drill]),
) as Record<VisionDrillId, VisionDrillInfo>;

export const drillSupportsInput = (drill: VisionDrillId, input: VisionInput): boolean =>
  input === 'touch' || VISION_DRILL_BY_ID[drill].bodyHowTo !== null;

export const BODY_VISION_DRILLS: readonly VisionDrillId[] = VISION_DRILLS.filter(drill => drill.bodyHowTo !== null).map(
  drill => drill.id,
);

export const VISION_LEVEL_NAMES: Record<VisionLevel, string> = {
  1: 'Warm',
  2: 'Game speed',
  3: 'Elite',
};

export const VISION_LEVEL_HELP: Record<VisionLevel, string> = {
  1: 'Slower balls and a contact ring to guide you.',
  2: 'Closer to game speed. The ring still shows.',
  3: 'Fast, no ring, the ball vanishes earlier and breaks later.',
};

/** Trials in each drill of the warm-up circuit. */
export const WARMUP_TRIALS_PER_DRILL = 5;
