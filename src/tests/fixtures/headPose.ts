/**
 * Made-up pose frames for head-turn tests. Geometry is a simple top-down head
 * model (ears either side of the head centre, nose in front), drawn in the
 * player's own left/right and then flipped into raw camera-image x, the way a
 * front camera delivers it. These are synthetic; they say nothing about how
 * the real tracker behaves on a phone.
 */
export type HeadPoseInput = {
  /** Head turn in degrees; positive is toward the player's right. */
  yawDeg?: number;
  /** Upper-body turn in degrees; the head turns with it unless headFollows is false. */
  torsoDeg?: number;
  headFollows?: boolean;
  /** Whole-body sideways move, as image width share, toward the player's right. */
  shift?: number;
  /** Distance scale: above 1 is nearer the phone. */
  scale?: number;
  noseVisibility?: number;
  earVisibility?: number;
  eyeVisibility?: number;
  shoulderVisibility?: number;
  hideEars?: boolean;
  hideEyes?: boolean;
  /** When false, x is returned in the player's own view (an already flipped picture). */
  rawFrontCamera?: boolean;
};

const HEAD_R = 0.04;
const NOSE_D = 0.052;
const EYE_E = 0.025;
const EYE_F = 0.04;
const SHOULDER_HALF = 0.1;

export function headPose(input: HeadPoseInput = {}) {
  const s = input.scale ?? 1;
  const cx = 0.5 + (input.shift ?? 0);
  const torso = ((input.torsoDeg ?? 0) * Math.PI) / 180;
  const headYawDeg = (input.yawDeg ?? 0) + (input.headFollows === false ? 0 : (input.torsoDeg ?? 0));
  const yaw = (headYawDeg * Math.PI) / 180;
  const shoulderY = 0.36;
  const toX = (playerX: number) => (input.rawFrontCamera === false ? playerX : 1 - playerX);
  const at = (dx: number) => toX(cx + dx * s);
  const y = (dy: number) => shoulderY + dy * s;
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.05 }));
  const ear = input.hideEars ? 0.05 : (input.earVisibility ?? 0.9);
  const eye = input.hideEyes ? 0.05 : (input.eyeVisibility ?? 0.92);
  // The far ear fades as the head turns away from it.
  const farFade = Math.min(0.5, Math.abs(Math.sin(yaw)) * 0.8);
  const rightEarVis = yaw > 0 ? Math.max(0.05, ear - farFade) : ear;
  const leftEarVis = yaw < 0 ? Math.max(0.05, ear - farFade) : ear;
  points[0] = { x: at(NOSE_D * Math.sin(yaw)), y: y(-0.13), visibility: input.noseVisibility ?? 0.95 };
  // Player's left eye/ear are on the player's left (negative side).
  points[2] = { x: at(-EYE_E * 0.6 * Math.cos(yaw) + EYE_F * Math.sin(yaw)), y: y(-0.15), visibility: eye };
  points[3] = { x: at(-EYE_E * Math.cos(yaw) + EYE_F * Math.sin(yaw)), y: y(-0.15), visibility: eye };
  points[5] = { x: at(EYE_E * 0.6 * Math.cos(yaw) + EYE_F * Math.sin(yaw)), y: y(-0.15), visibility: eye };
  points[6] = { x: at(EYE_E * Math.cos(yaw) + EYE_F * Math.sin(yaw)), y: y(-0.15), visibility: eye };
  points[7] = { x: at(-HEAD_R * Math.cos(yaw)), y: y(-0.14), visibility: leftEarVis };
  points[8] = { x: at(HEAD_R * Math.cos(yaw)), y: y(-0.14), visibility: rightEarVis };
  const sv = input.shoulderVisibility ?? 0.92;
  points[11] = { x: at(-SHOULDER_HALF * Math.cos(torso)), y: y(0), visibility: sv };
  points[12] = { x: at(SHOULDER_HALF * Math.cos(torso)), y: y(0), visibility: sv };
  points[23] = { x: at(-0.08), y: y(0.3), visibility: 0.9 };
  points[24] = { x: at(0.08), y: y(0.3), visibility: 0.9 };
  return points;
}

/** Flips a raw front-camera frame into the player's view (what mirrored: false expects). */
export const flipX = (points: ReturnType<typeof headPose>) => points.map(p => ({ ...p, x: 1 - p.x }));
