import type { SportType } from '../config/sports';
import type { Flight, Point2 } from './flight';

/** The eight Sport Vision drills. */
export type VisionDrillId =
  | 'incoming'
  | 'riseDrop'
  | 'bigCurve'
  | 'blackout'
  | 'swingTake'
  | 'spinRead'
  | 'firstToArrive'
  | 'ballTracker';

/** A drill, or the sport warm-up circuit that strings several together. */
export type VisionProgramId = VisionDrillId | 'warmup';

export type BallKind =
  | 'soccer'
  | 'football'
  | 'volleyball'
  | 'basketball'
  | 'baseball'
  | 'softball'
  | 'tennis'
  | 'pickleball'
  | 'glove';

export type VisionInput = 'touch' | 'body';

/** 1 Warm, 2 Game speed, 3 Elite. */
export type VisionLevel = 1 | 2 | 3;

/** Body answers are the four moves the camera reads: lean left or right, jump, squat. */
export type MoveAnswer = 'left' | 'right' | 'up' | 'down';

export type MarkerColor = 'red' | 'blue' | 'green' | 'yellow';
export const MARKER_COLORS: readonly MarkerColor[] = ['red', 'blue', 'green', 'yellow'];

export interface TrialBall {
  flight: Flight;
  kind: BallKind;
  /** Wait after the trial's release before this ball leaves (several balls). */
  delayMs: number;
  /** Spin Read: the colour on the ball. */
  marker?: MarkerColor;
}

/** A target area on the contact plane, in metres (Swing or Take). */
export interface ContactZone {
  left: number;
  right: number;
  bottom: number;
  top: number;
  label: string;
}

export type TrialResponse =
  /** Hit the ball as it reaches you. Body: move toward it as it arrives. */
  | { kind: 'timing'; bodyAnswer: MoveAnswer }
  /** Call where it ends up before it gets there. */
  | { kind: 'read'; answer: MoveAnswer; options: readonly MoveAnswer[] }
  /** It vanishes; tap where it will cross (body: which way to go). */
  | { kind: 'predict'; answer: MoveAnswer }
  /** Swing at a good one, leave a bad one. */
  | { kind: 'goNoGo'; go: boolean }
  /** Pick the ball that gets to you first. */
  | { kind: 'firstArrival'; answerIndex: number; bodyAnswers?: readonly MoveAnswer[] }
  /** Name the colour you saw on the ball. */
  | { kind: 'color'; answer: MarkerColor; options: readonly MarkerColor[] }
  /** Follow the marked balls, then pick them. */
  | { kind: 'track'; targets: readonly number[] };

export interface TrackerSetup {
  count: number;
  /** The sport ball drawn for every tracker ball. */
  kind: BallKind;
  /** Ms the targets glow before they move. */
  highlightMs: number;
  moveMs: number;
  /** Start positions on a 0 to 1 box and speeds in box units per second. */
  starts: readonly Point2[];
  velocities: readonly Point2[];
  /** Depth wave per ball: [base distance, swing, phase]. */
  depth: readonly [number, number, number][];
}

export interface VisionTrial {
  id: string;
  drill: VisionDrillId;
  sport: SportType;
  /** The sport scenario, e.g. "Curveball". */
  scenario: string;
  /** One line telling the player what to do. */
  instruction: string;
  balls: TrialBall[];
  response: TrialResponse;
  /** Random wait before release, so the start can't be timed. */
  foreperiodMs: number;
  /** Blackout: the ball disappears after this fraction of the flight. */
  hideAfterU?: number;
  /** Show the contact ring (Warm level). */
  showRing: boolean;
  zone?: ContactZone;
  tracker?: TrackerSetup;
  /** Swing or Take: this ball is a fake that stops short and pulls back. */
  fake?: boolean;
  /** Spin Read: when the colour can be seen. */
  markerMode?: 'always' | 'spin' | 'brief';
}

export type TrialStatus =
  | 'perfect'
  | 'good'
  | 'early'
  | 'late'
  | 'offTarget'
  | 'correct'
  | 'wrong'
  | 'correctLeave'
  | 'chased'
  | 'missed'
  | 'falseStart'
  | 'void';

export interface TrialOutcome {
  trialId: string;
  drill: VisionDrillId;
  scenario: string;
  status: TrialStatus;
  points: number;
  /** Response time minus contact time; below 0 is early. */
  timingErrorMs?: number;
  /** How long before contact the call was made (reads). */
  leadMs?: number;
  /** Distance from the true crossing point, in centimetres (Blackout taps). */
  spatialErrorCm?: number;
  /** Tracker: targets found out of targets. */
  found?: number;
  of?: number;
  /** Camera play: the move that was read, and the move the ball needed, when they differ. */
  moved?: MoveAnswer;
  expected?: MoveAnswer;
}

export const isScoredOutcome = (outcome: TrialOutcome) => outcome.status !== 'void';
