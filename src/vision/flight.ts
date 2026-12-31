/**
 * Ball flight for Sport Vision.
 *
 * A flight is a path from release to the contact plane in front of the player.
 * Distance (z, metres from the eyes) closes on a smooth curve, so a ball starts
 * small and far away and grows as it comes in. Side (x) and height (y) follow
 * one or two quadratic Bezier segments, which covers straight throws, rising
 * balls, dips, big bends and a bounce. An optional wobble adds float or
 * knuckle movement.
 *
 * Everything here is pure: the same flight and time always give the same point.
 */

export interface Point2 {
  x: number;
  y: number;
}

/** One quadratic Bezier segment of the side and height path. */
export interface FlightSegment {
  /** Fraction of the flight (0 to 1) where this segment ends. The last one ends at 1. */
  endsAt: number;
  from: Point2;
  control: Point2;
  to: Point2;
}

export interface FlightWobble {
  /** Side movement in metres at the end of the flight. */
  amplitude: number;
  /** Full side-to-side swings over the flight. */
  cycles: number;
}

export interface Flight {
  durationMs: number;
  /** Release distance in metres. */
  startZ: number;
  /** Contact distance in metres (the contact plane). */
  endZ: number;
  segments: FlightSegment[];
  wobble?: FlightWobble;
  /** Ball radius in metres. */
  radiusM: number;
  /** Spin turns over the whole flight (drawn only). */
  spinTurns: number;
  /** 0 = closing speed is even; above 0 the ball slows a little as it comes in (air drag). */
  drag?: number;
}

export interface FlightSample {
  /** 0 to 1 through the flight; can go past 1 after contact. */
  u: number;
  x: number;
  y: number;
  z: number;
  /** Spin angle in radians. */
  spin: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const bezier = (a: number, c: number, b: number, s: number) =>
  (1 - s) * (1 - s) * a + 2 * (1 - s) * s * c + s * s * b;

/** Distance progress with drag: fast early, a little slower late. */
export const closingProgress = (u: number, drag = 0): number => {
  const t = clamp01(u);
  if (drag <= 0) return t;
  // Ease-out blend; drag 0.3 means 30% of the curve is eased.
  const eased = 1 - (1 - t) * (1 - t);
  return t * (1 - drag) + eased * drag;
};

/** Where the ball is at fraction u of the flight. Past 1 it keeps going toward and past the player. */
export const sampleFlight = (flight: Flight, u: number): FlightSample => {
  const t = Math.max(0, u);
  const within = clamp01(t);
  let start = 0;
  let segment = flight.segments[flight.segments.length - 1];
  for (const candidate of flight.segments) {
    if (within <= candidate.endsAt + 1e-9) {
      segment = candidate;
      break;
    }
    start = candidate.endsAt;
  }
  const span = Math.max(1e-6, segment.endsAt - start);
  const s = clamp01((within - start) / span);
  let x = bezier(segment.from.x, segment.control.x, segment.to.x, s);
  const y = bezier(segment.from.y, segment.control.y, segment.to.y, s);
  if (flight.wobble) {
    x += flight.wobble.amplitude * within * Math.sin(2 * Math.PI * flight.wobble.cycles * within);
  }
  const progress = closingProgress(within, flight.drag);
  let z = flight.startZ + (flight.endZ - flight.startZ) * progress;
  if (t > 1) {
    // After contact the ball keeps coming at the last closing speed and passes the player.
    const closingPerU = (flight.startZ - flight.endZ) * (1 - (flight.drag ?? 0));
    z = Math.max(0.25, flight.endZ - closingPerU * (t - 1));
  }
  return { u: t, x, y, z, spin: 2 * Math.PI * flight.spinTurns * t };
};

/** The flight's contact point (side and height at the contact plane). */
export const contactPoint = (flight: Flight): Point2 => {
  const last = flight.segments[flight.segments.length - 1];
  return { x: last.to.x, y: last.to.y };
};

/** Fraction of the flight at a time since release. */
export const flightProgress = (flight: Flight, elapsedMs: number): number =>
  elapsedMs / Math.max(1, flight.durationMs);

export interface Viewport {
  width: number;
  height: number;
}

/**
 * Half the visible width in metres at 1 m. 0.6 is about a 62 degree view, close
 * to a phone held at arm's length showing the space in front of you.
 */
export const VIEW_HALF_SPAN_M = 0.6;
/** Smallest ball drawn, in CSS pixels, so a far baseball is still a dot. */
export const MIN_BALL_RADIUS_PX = 2.5;

export interface ScreenBall {
  x: number;
  y: number;
  radius: number;
}

/** Perspective projection from metres to CSS pixels. The eye line sits at 45% of the height. */
export const projectToScreen = (
  point: { x: number; y: number; z: number },
  radiusM: number,
  viewport: Viewport,
): ScreenBall => {
  const scale = Math.min(viewport.width, viewport.height) / (2 * VIEW_HALF_SPAN_M);
  const z = Math.max(0.05, point.z);
  return {
    x: viewport.width / 2 + (point.x / z) * scale,
    y: viewport.height * 0.45 - (point.y / z) * scale,
    radius: Math.max(MIN_BALL_RADIUS_PX, (radiusM / z) * scale),
  };
};

/** Inverse of projectToScreen on the contact plane: pixels back to metres at distance z. */
export const unprojectAtDistance = (
  screen: { x: number; y: number },
  z: number,
  viewport: Viewport,
): Point2 => {
  const scale = Math.min(viewport.width, viewport.height) / (2 * VIEW_HALF_SPAN_M);
  return {
    x: ((screen.x - viewport.width / 2) / scale) * z,
    y: ((viewport.height * 0.45 - screen.y) / scale) * z,
  };
};

/** One straight or arcing segment from release to contact. */
export const singleSegment = (from: Point2, control: Point2, to: Point2): FlightSegment[] => [
  { endsAt: 1, from, control, to },
];

/** Two segments that meet on the floor at fraction bounceAt (a bounce). */
export const bounceSegments = (
  from: Point2,
  floorY: number,
  bounceX: number,
  bounceAt: number,
  to: Point2,
  arc: number,
): FlightSegment[] => {
  const bounce = { x: bounceX, y: floorY };
  return [
    {
      endsAt: bounceAt,
      from,
      control: { x: (from.x + bounceX) / 2, y: Math.max(from.y, floorY) + arc * 0.4 },
      to: bounce,
    },
    {
      endsAt: 1,
      from: bounce,
      control: { x: (bounceX + to.x) / 2, y: Math.max(to.y, floorY) + arc },
      to,
    },
  ];
};
