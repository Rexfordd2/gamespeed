/**
 * Scan Check by head turn: the round flow on made-up frames, using the real
 * head reader, the shared round flow and the shared timing judge. Synthetic
 * only; it shows the rules work, not that a phone camera reads heads well.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HEAD_SCAN_PRACTICE_COUNT,
  HEAD_SCAN_ROUND_COUNT,
  buildHeadScanRounds,
  createHeadScanSession,
  headScanOutcomeLabel,
  summarizeHeadScan,
  type HeadScanRoundPlan,
  type HeadScanSnapshot,
} from '../input/headScanCheck';
import { headPose, type HeadPoseInput } from './fixtures/headPose';

const STEP = 34;

/** A fixed random sequence, so rounds are repeatable. */
const seeded = (seed = 7) => {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
};

type Policy = (ctx: { snap: HeadScanSnapshot; sinceGoMs: number | null; nowMs: number }) => HeadPoseInput | null;

function play(
  plans: HeadScanRoundPlan[],
  policy: Policy,
  options: { maxMs?: number; body?: (nowMs: number) => { ready: boolean; still: boolean } } = {},
) {
  const session = createHeadScanSession({ rounds: plans });
  let snap = session.start();
  let now = 0;
  let goAt: number | null = null;
  const seen: HeadScanSnapshot[] = [];
  while (snap.phase !== 'done' && now < (options.maxMs ?? 200_000)) {
    now += STEP;
    const pose = policy({ snap, sinceGoMs: goAt == null ? null : now - goAt, nowMs: now });
    const body = options.body?.(now) ?? { ready: true, still: true };
    snap = session.frame({
      nowMs: now,
      mediaTimeS: now / 1000,
      landmarks: pose ? headPose(pose) : null,
      body: { ...body, trackingQuality: pose ? 'good' : 'lost' },
    });
    if (snap.phase === 'cue') {
      // The cue is drawn on the next animation frame.
      now += 1;
      snap = session.present({ atMs: now, mediaTimeS: now / 1000 });
      goAt = snap.phase === 'go' ? now : null;
    }
    if (snap.phase !== 'go') goAt = snap.phase === 'cue' ? goAt : null;
    seen.push(snap);
  }
  return { snap, seen, session };
}

const toward = (snap: HeadScanSnapshot, deg = 25): HeadPoseInput => ({ yawDeg: snap.cue === 'left' ? -deg : deg });
const away = (snap: HeadScanSnapshot, deg = 25): HeadPoseInput => ({ yawDeg: snap.cue === 'left' ? deg : -deg });

/** Turns toward the cue after reactMs, holds it, faces the phone again once the result shows. */
const athlete =
  (reactMs = 300, turn: (snap: HeadScanSnapshot) => HeadPoseInput = snap => toward(snap)): Policy =>
  ({ snap, sinceGoMs }) =>
    snap.phase === 'go' && sinceGoMs != null && sinceGoMs >= reactMs ? turn(snap) : {};

const plansFor = (cues: Array<'left' | 'right'>, practice = 0): HeadScanRoundPlan[] =>
  cues.map((cue, i) => ({ cue, delayMs: 1500 + (i % 3) * 700, practice: i < practice, level: 0 }));

describe('buildHeadScanRounds', () => {
  it('puts practice cues first and counts ten after them', () => {
    const plans = buildHeadScanRounds({ practice: true, increasingDifficulty: false }, seeded());
    expect(plans).toHaveLength(HEAD_SCAN_PRACTICE_COUNT + HEAD_SCAN_ROUND_COUNT);
    expect(plans.slice(0, HEAD_SCAN_PRACTICE_COUNT).every(p => p.practice)).toBe(true);
    expect(plans.slice(HEAD_SCAN_PRACTICE_COUNT).every(p => !p.practice)).toBe(true);
    expect(buildHeadScanRounds({ practice: false, increasingDifficulty: false }, seeded())).toHaveLength(10);
  });

  it('random waits of 1.5 to 4 s, never the same side three times running, sides about even', () => {
    for (let seed = 1; seed < 40; seed += 1) {
      const plans = buildHeadScanRounds({ practice: false, increasingDifficulty: false }, seeded(seed));
      expect(plans.every(p => p.delayMs >= 1500 && p.delayMs <= 4000)).toBe(true);
      for (let i = 2; i < plans.length; i += 1) {
        expect(plans[i]!.cue === plans[i - 1]!.cue && plans[i]!.cue === plans[i - 2]!.cue).toBe(false);
      }
      const left = plans.filter(p => p.cue === 'left').length;
      expect(Math.abs(left - (plans.length - left))).toBeLessThanOrEqual(2);
    }
  });

  it('harder as it goes only changes the cue level, and never in practice', () => {
    const plans = buildHeadScanRounds({ practice: true, increasingDifficulty: true }, seeded());
    expect(plans.slice(0, 3).every(p => p.level === 0)).toBe(true);
    const counted = plans.slice(3).map(p => p.level);
    expect(counted[0]).toBe(0);
    expect(counted[counted.length - 1]).toBe(2);
    expect(buildHeadScanRounds({ practice: false, increasingDifficulty: false }, seeded()).every(p => p.level === 0)).toBe(true);
  });
});

describe('a round of Scan Check', () => {
  it('correct turns after the cue are counted with camera-estimated times', () => {
    const plans = plansFor(['left', 'right', 'left', 'right', 'right', 'left']);
    const { snap } = play(plans, athlete(300));
    expect(snap.phase).toBe('done');
    expect(snap.results.map(r => r.outcome.status)).toEqual(Array(6).fill('valid'));
    const summary = summarizeHeadScan(snap.results);
    expect(summary.correct).toBe(6);
    expect(summary.medianMs).toBeGreaterThanOrEqual(300);
    expect(summary.medianMs).toBeLessThan(400);
    expect(summary.left).toMatchObject({ cued: 3, correct: 3 });
    expect(summary.right).toMatchObject({ cued: 3, correct: 3 });
    expect(summary.turnedLeft).toBe(3);
    expect(summary.turnedRight).toBe(3);
    expect(summary.measurement).toBe('estimated_head_orientation_response');
  });

  it('turning the wrong way is a direction error', () => {
    const { snap } = play(plansFor(['left', 'right', 'left']), athlete(300, snap => away(snap)));
    expect(snap.results.map(r => r.outcome.status)).toEqual(['wrong_direction', 'wrong_direction', 'wrong_direction']);
    const summary = summarizeHeadScan(snap.results);
    expect(summary.directionErrors).toBe(3);
    expect(summary.correct).toBe(0);
    expect(summary.medianMs).toBeNull();
    expect(summary.turnedRight).toBe(2);
  });

  it('turning before the cue is a false start', () => {
    const { snap } = play(plansFor(['left']), ({ snap: s }) => (s.phase === 'wait' && s.roundIndex === 0 ? { yawDeg: -25 } : {}));
    expect(snap.results[0]!.outcome).toEqual({ status: 'false_start', reason: 'before_cue' });
    expect(snap.results[0]!.cause).toBeNull();
    expect(summarizeHeadScan(snap.results).falseStarts).toBe(1);
  });

  it('turning the shoulders after the cue is marked as a torso turn, not a head response', () => {
    const { snap } = play(plansFor(['right', 'left']), athlete(300, () => ({ torsoDeg: 40 })));
    expect(snap.results.map(r => r.cause)).toEqual(['torso_rotation', 'torso_rotation']);
    expect(snap.results.every(r => r.outcome.status === 'low_confidence')).toBe(true);
    const summary = summarizeHeadScan(snap.results);
    expect(summary.torsoRotations).toBe(2);
    expect(summary.unclear).toBe(0);
    expect(summary.correct).toBe(0);
    expect(headScanOutcomeLabel(snap.results[0]!)).toMatch(/Shoulders turned/);
  });

  it('stepping sideways after the cue is marked as a body move', () => {
    const { snap } = play(plansFor(['right']), athlete(300, () => ({ shift: 0.08 })));
    expect(snap.results[0]!.cause).toBe('body_moved');
    expect(summarizeHeadScan(snap.results).bodyMoves).toBe(1);
  });

  it("a lean the movement engine sees during the wait is a body-move false start", () => {
    let leaning = false;
    const { snap } = play(
      plansFor(['left']),
      ({ snap: s }) => {
        leaning = s.phase === 'wait' && s.roundIndex === 0;
        return {};
      },
      { body: () => ({ ready: true, still: !leaning }) },
    );
    expect(snap.results[0]!.outcome.status).toBe('false_start');
    expect(snap.results[0]!.cause).toBe('body_moved');
    expect(summarizeHeadScan(snap.results).falseStarts).toBe(0);
  });

  it('no turn within the window is a missed cue', () => {
    const { snap } = play(plansFor(['left', 'right']), () => ({}));
    expect(snap.results.map(r => r.outcome.status)).toEqual(['missed', 'missed']);
    expect(summarizeHeadScan(snap.results).missed).toBe(2);
  });

  it('losing the head points after the cue stops scoring that round as a tracking interruption', () => {
    const { snap } = play(plansFor(['left']), ({ snap: s, sinceGoMs }) =>
      s.phase === 'go' && sinceGoMs != null && sinceGoMs > 100 ? { noseVisibility: 0.1 } : {},
    );
    expect(snap.results[0]!.outcome.status).toBe('tracking_lost');
    expect(summarizeHeadScan(snap.results).trackingInterruptions).toBe(1);
  });

  it('losing the head before the cue restarts the wait with no outcome', () => {
    let hidden = 0;
    const { snap, seen } = play(plansFor(['right']), ({ snap: s, sinceGoMs }) => {
      if (s.phase === 'wait' && hidden < 12) {
        hidden += 1;
        return null;
      }
      return s.phase === 'go' && (sinceGoMs ?? 0) >= 300 ? toward(s) : {};
    });
    // The wait went back to the start: the round passed through center again.
    const phases = seen.map(s => s.phase);
    expect(phases.indexOf('center', phases.indexOf('wait'))).toBeGreaterThan(-1);
    expect(hidden).toBe(12);
    expect(snap.results).toHaveLength(1);
    expect(snap.results[0]!.outcome.status).toBe('valid');
  });

  it('weak head points make the turn unclear rather than correct', () => {
    const { snap } = play(plansFor(['right']), athlete(300, s => ({ ...toward(s), earVisibility: 0.4, eyeVisibility: 0.38 })));
    expect(snap.results[0]!.outcome.status).toBe('low_confidence');
    expect(snap.results[0]!.cause).toBeNull();
    expect(summarizeHeadScan(snap.results).unclear).toBe(1);
  });

  it('the next cue waits until the head is back facing the phone', () => {
    let held = 0;
    const { seen, snap } = play(plansFor(['left', 'right']), ({ snap: s, sinceGoMs }) => {
      if (s.roundIndex === 0 && s.phase === 'go' && (sinceGoMs ?? 0) >= 300) return { yawDeg: -25 };
      // After the first result, keep the head turned for a while.
      if (s.roundIndex === 1 && (s.phase === 'result' || s.phase === 'center') && held < 60) {
        held += 1;
        return { yawDeg: -25 };
      }
      return s.phase === 'go' && (sinceGoMs ?? 0) >= 300 ? toward(s) : {};
    });
    const centerFrames = seen.filter(s => s.roundIndex === 1 && s.phase === 'center').length;
    expect(centerFrames).toBeGreaterThan(20);
    expect(snap.results.map(r => r.outcome.status)).toEqual(['valid', 'valid']);
  });

  it('a head shake after the cue is judged on its first turn only', () => {
    const { snap } = play(plansFor(['left']), ({ snap: s, sinceGoMs }) => {
      if (s.phase !== 'go' || sinceGoMs == null || sinceGoMs < 300) return {};
      return { yawDeg: Math.floor(sinceGoMs / 70) % 2 === 0 ? 25 : -25 };
    });
    expect(snap.results[0]!.outcome.status).toBe('wrong_direction');
  });

  it('practice rounds show feedback but are left out of the summary', () => {
    const plans = plansFor(['left', 'right', 'left', 'right', 'left'], 2);
    const { snap } = play(plans, ({ snap: s, sinceGoMs }) =>
      s.phase === 'go' && (sinceGoMs ?? 0) >= 300 ? (s.plan?.practice ? away(s) : toward(s)) : {},
    );
    expect(snap.results.filter(r => r.practice).map(r => r.outcome.status)).toEqual(['wrong_direction', 'wrong_direction']);
    const summary = summarizeHeadScan(snap.results);
    expect(summary.rounds).toBe(3);
    expect(summary.correct).toBe(3);
    expect(summary.directionErrors).toBe(0);
  });

  it('pausing after the cue records an interruption and resuming takes a new still reading', () => {
    const plans = plansFor(['left', 'right']);
    const session = createHeadScanSession({ rounds: plans });
    let snap = session.start();
    let now = 0;
    while (snap.phase !== 'cue' && now < 20_000) {
      now += STEP;
      snap = session.frame({ nowMs: now, mediaTimeS: now / 1000, landmarks: headPose(), body: { ready: true, still: true, trackingQuality: 'good' } });
    }
    snap = session.present({ atMs: now, mediaTimeS: now / 1000 });
    snap = session.pause();
    expect(snap.phase).toBe('paused');
    expect(snap.results[0]!.outcome.status).toBe('interrupted');
    snap = session.resume();
    expect(snap.phase).toBe('calibrating');
    expect(snap.head.status).toBe('no_head');
    expect(summarizeHeadScan(snap.results).trackingInterruptions).toBe(1);
  });

  it('frames where the tracker did not run move time on without judging anything', () => {
    const session = createHeadScanSession({ rounds: plansFor(['left']) });
    session.start();
    const snap = session.frame({ nowMs: 34, mediaTimeS: null, landmarks: undefined, body: null });
    expect(snap.phase).toBe('calibrating');
    expect(snap.results).toHaveLength(0);
  });
});

describe('summary wording', () => {
  it('labels say what happened in plain words, with no clinical terms', () => {
    const labels = [
      headScanOutcomeLabel({ outcome: { status: 'valid', responseMs: 412, direction: 'left' }, cause: null }),
      headScanOutcomeLabel({ outcome: { status: 'missed' }, cause: null }),
      headScanOutcomeLabel({ outcome: { status: 'tracking_lost' }, cause: null }),
      headScanOutcomeLabel({ outcome: { status: 'low_confidence', direction: 'up', matched: false }, cause: 'body_moved' }),
    ];
    expect(labels).toEqual(['412 ms', 'Missed', 'Lost your head points', 'Body moved: keep your feet and body still']);
    for (const label of labels) expect(label).not.toMatch(/gaze|vision|attention|cognit|diagnos|deficit|impair/i);
  });
});

describe('switch', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off by default and needs both body modes and its own switch', async () => {
    const load = async () => {
      vi.resetModules();
      return (await import('../config/featureFlags')).headScanCheckEnabled();
    };
    expect(await load()).toBe(false);
    vi.stubEnv('VITE_ENABLE_HEAD_SCAN_CHECK', 'true');
    expect(await load()).toBe(false);
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    expect(await load()).toBe(true);
    vi.stubEnv('VITE_ENABLE_HEAD_SCAN_CHECK', 'false');
    expect(await load()).toBe(false);
  });
});
