import { contactPoint, projectToScreen, sampleFlight, unprojectAtDistance, type Viewport } from './flight';
import { CONTACT_Z } from './scenarios';
import { trackerDepth, trackerPosition } from './tracker';
import type {
  MarkerColor,
  MoveAnswer,
  TrialOutcome,
  TrialStatus,
  VisionInput,
  VisionTrial,
} from './types';

/**
 * The Sport Vision judge. It runs one set of trials and scores each response.
 * It holds no timers: the screen calls tick() on every animation frame and
 * passes in taps, camera moves and button picks with the time they happened.
 * Times are performance.now() milliseconds. Camera moves are timed from when
 * the move began (movement-v2 startedAtMs), and camera timing windows are wider
 * because a camera estimate is less exact than a tap.
 */

export const VISION_RULES = {
  version: 'sport-vision-v1',
  touchTiming: { perfectMs: 60, goodMs: 140, windowMs: 350 },
  bodyTiming: { perfectMs: 120, goodMs: 250, windowMs: 450 },
  /** Reads (Big Curve, Blackout body, First to Arrive) count until this long after contact. */
  readGraceMs: { touch: 120, body: 200 },
  /** Swing or Take: a swing counts until this long after contact. */
  goGraceMs: { touch: 150, body: 250 },
  /** Blackout taps count until this long after contact. */
  predictGraceMs: 500,
  /** Blackout tap distance tiers, in centimetres on the contact plane. */
  predictCm: { perfect: 8, good: 16, close: 28 },
  colorAnswerMs: 4000,
  trackerSelectMs: 10000,
  feedbackMs: 750,
  /** A tap counts on the ball within this many pixels, or twice its drawn radius if bigger. */
  tapHitPx: 48,
  /** First to Arrive: a tap picks the nearest ball within this many pixels. */
  pickPx: 90,
} as const;

/**
 * Camera play: a move that was read but did not end the ball, so the screen can
 * say why (too soon, before the ball left, or a move this ball does not take).
 */
export interface VisionNotice {
  kind: 'tooSoon' | 'waitForBall' | 'notThisMove' | 'waitForVanish';
  at: number;
  moved: MoveAnswer;
  /** notThisMove: the moves this ball does take. */
  options?: readonly MoveAnswer[];
}

export type VisionPhase = 'waiting' | 'flight' | 'answer' | 'highlight' | 'tracking' | 'select' | 'feedback' | 'paused' | 'done';

export interface BallTiming {
  launchAt: number;
  contactAt: number;
}

export interface VisionSessionSnapshot {
  phase: VisionPhase;
  trialIndex: number;
  total: number;
  trial: VisionTrial | null;
  trialStartAt: number;
  releaseAt: number;
  balls: BallTiming[];
  /** First contact of the trial (the one that matters for scoring). */
  contactAt: number;
  /** Blackout: when the ball disappears. */
  hideAt: number | null;
  /** Tracker: when moving starts and stops. */
  moveStartAt: number | null;
  moveEndAt: number | null;
  picks: readonly number[];
  lastOutcome: TrialOutcome | null;
  outcomes: readonly TrialOutcome[];
  /** The last thing the player did, for drawing a tap marker. */
  lastTap: { x: number; y: number; at: number } | null;
  /** Camera play: the last move that was read but not judged, and why. */
  notice: VisionNotice | null;
}

export interface VisionSession {
  start: (nowMs: number) => void;
  tick: (nowMs: number) => VisionSessionSnapshot;
  tap: (point: { x: number; y: number }, nowMs: number) => VisionSessionSnapshot;
  move: (direction: MoveAnswer, startedAtMs: number, nowMs: number) => VisionSessionSnapshot;
  chooseColor: (color: MarkerColor, nowMs: number) => VisionSessionSnapshot;
  setViewport: (viewport: Viewport) => void;
  /** The player left the camera's view: the current ball is not counted and is played again. */
  pause: (nowMs: number) => VisionSessionSnapshot;
  resume: (nowMs: number) => VisionSessionSnapshot;
  snapshot: () => VisionSessionSnapshot;
}

const timingTier = (errorMs: number, input: VisionInput): { status: TrialStatus; points: number } => {
  const rules = input === 'body' ? VISION_RULES.bodyTiming : VISION_RULES.touchTiming;
  const size = Math.abs(errorMs);
  if (size <= rules.perfectMs) return { status: 'perfect', points: 100 };
  if (size <= rules.goodMs) return { status: 'good', points: 70 };
  return { status: errorMs < 0 ? 'early' : 'late', points: 30 };
};

const leadBonus = (leadMs: number, durationMs: number) =>
  Math.round(Math.min(1, Math.max(0, leadMs / Math.max(1, durationMs * 0.6))) * 40);

export const createVisionSession = (
  trials: readonly VisionTrial[],
  input: VisionInput,
  initialViewport: Viewport = { width: 390, height: 700 },
): VisionSession => {
  let viewport = initialViewport;
  let index = 0;
  let phase: VisionPhase = 'waiting';
  let started = false;
  let trialStartAt = 0;
  let feedbackUntil = 0;
  let answerUntil = 0;
  let picks: number[] = [];
  let lastOutcome: TrialOutcome | null = null;
  let lastTap: VisionSessionSnapshot['lastTap'] = null;
  let notice: VisionNotice | null = null;
  const outcomes: TrialOutcome[] = [];

  const current = () => trials[index] ?? null;

  const releaseAt = () => trialStartAt + (current()?.foreperiodMs ?? 0);

  const ballTimings = (): BallTiming[] => {
    const trial = current();
    if (!trial) return [];
    const release = releaseAt();
    return trial.balls.map(ball => ({
      launchAt: release + ball.delayMs,
      contactAt: release + ball.delayMs + ball.flight.durationMs,
    }));
  };

  const firstContact = () => {
    const timings = ballTimings();
    return timings.length ? Math.min(...timings.map(timing => timing.contactAt)) : releaseAt();
  };

  const hideAt = () => {
    const trial = current();
    if (!trial?.hideAfterU || !trial.balls[0]) return null;
    return releaseAt() + trial.balls[0].flight.durationMs * trial.hideAfterU;
  };

  const trackerTimes = () => {
    const trial = current();
    if (!trial?.tracker) return { moveStartAt: null, moveEndAt: null };
    const moveStartAt = releaseAt() + trial.tracker.highlightMs;
    return { moveStartAt, moveEndAt: moveStartAt + trial.tracker.moveMs };
  };

  const snapshot = (): VisionSessionSnapshot => {
    const timings = ballTimings();
    return {
      phase,
      trialIndex: index,
      total: trials.length,
      trial: current(),
      trialStartAt,
      releaseAt: releaseAt(),
      balls: timings,
      contactAt: firstContact(),
      hideAt: hideAt(),
      ...trackerTimes(),
      picks,
      lastOutcome,
      outcomes,
      lastTap,
      notice,
    };
  };

  const beginTrial = (nowMs: number) => {
    trialStartAt = nowMs;
    picks = [];
    notice = null;
    phase = index >= trials.length ? 'done' : 'waiting';
  };

  const finish = (outcome: Omit<TrialOutcome, 'trialId' | 'drill' | 'scenario'>, nowMs: number) => {
    const trial = current();
    if (!trial || phase === 'feedback' || phase === 'done') return;
    const full: TrialOutcome = { trialId: trial.id, drill: trial.drill, scenario: trial.scenario, ...outcome };
    outcomes.push(full);
    lastOutcome = full;
    phase = 'feedback';
    feedbackUntil = nowMs + VISION_RULES.feedbackMs;
  };

  /** Is the response time inside the flight window (after launch)? */
  const inFlight = (atMs: number) => {
    const timings = ballTimings();
    return timings.length > 0 && atMs >= timings[0].launchAt;
  };

  const screenOf = (ballIndex: number, atMs: number) => {
    const trial = current();
    const ball = trial?.balls[ballIndex];
    const timing = ballTimings()[ballIndex];
    if (!trial || !ball || !timing) return null;
    const u = (atMs - timing.launchAt) / Math.max(1, ball.flight.durationMs);
    const sample = sampleFlight(ball.flight, Math.max(0, u));
    return projectToScreen(sample, ball.flight.radiusM, viewport);
  };

  const judgeTiming = (responseAt: number, onBall: boolean | null, direction: MoveAnswer | null, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'timing') return;
    const errorMs = Math.round(responseAt - firstContact());
    const rules = input === 'body' ? VISION_RULES.bodyTiming : VISION_RULES.touchTiming;
    // Camera play: a move far too soon is not judged. The player is told and can
    // come back to the middle and move again as the ball arrives.
    if (input === 'body' && direction !== null && errorMs < -rules.windowMs) {
      notice = { kind: 'tooSoon', at: nowMs, moved: direction };
      return;
    }
    if (input === 'body' && direction !== null && direction !== trial.response.bodyAnswer) {
      finish({ status: 'wrong', points: 0, timingErrorMs: errorMs, moved: direction, expected: trial.response.bodyAnswer }, nowMs);
      return;
    }
    if (onBall === false) {
      finish({ status: 'offTarget', points: 0, timingErrorMs: errorMs }, nowMs);
      return;
    }
    if (errorMs < -rules.windowMs) {
      finish({ status: 'early', points: 0, timingErrorMs: errorMs }, nowMs);
      return;
    }
    finish({ ...timingTier(errorMs, input), timingErrorMs: errorMs }, nowMs);
  };

  const judgeRead = (answer: MoveAnswer, responseAt: number, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'read') return;
    if (!trial.response.options.includes(answer)) {
      notice = { kind: 'notThisMove', at: nowMs, moved: answer, options: trial.response.options };
      return;
    }
    const leadMs = Math.round(firstContact() - responseAt);
    const durationMs = trial.balls[0]?.flight.durationMs ?? 1000;
    if (answer === trial.response.answer) {
      finish({ status: 'correct', points: 60 + leadBonus(leadMs, durationMs), leadMs }, nowMs);
    } else {
      finish({ status: 'wrong', points: 0, leadMs, moved: answer, expected: trial.response.answer }, nowMs);
    }
  };

  const judgePredictMove = (answer: MoveAnswer, responseAt: number, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'predict') return;
    const leadMs = Math.round(firstContact() - responseAt);
    const durationMs = trial.balls[0]?.flight.durationMs ?? 1000;
    if (answer === trial.response.answer) finish({ status: 'correct', points: 60 + leadBonus(leadMs, durationMs), leadMs }, nowMs);
    else finish({ status: 'wrong', points: 0, leadMs, moved: answer, expected: trial.response.answer }, nowMs);
  };

  const judgePredictTap = (point: { x: number; y: number }, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'predict' || !trial.balls[0]) return;
    const guess = unprojectAtDistance(point, CONTACT_Z, viewport);
    const truth = contactPoint(trial.balls[0].flight);
    const cm = Math.round(Math.hypot(guess.x - truth.x, guess.y - truth.y) * 100);
    const tiers = VISION_RULES.predictCm;
    const leadMs = Math.round(firstContact() - nowMs);
    if (cm <= tiers.perfect) finish({ status: 'perfect', points: 100, spatialErrorCm: cm, leadMs }, nowMs);
    else if (cm <= tiers.good) finish({ status: 'good', points: 75, spatialErrorCm: cm, leadMs }, nowMs);
    else if (cm <= tiers.close) finish({ status: 'good', points: 45, spatialErrorCm: cm, leadMs }, nowMs);
    else finish({ status: 'offTarget', points: 0, spatialErrorCm: cm, leadMs }, nowMs);
  };

  const judgeGo = (responseAt: number, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'goNoGo') return;
    if (!trial.response.go) {
      finish({ status: 'chased', points: 0 }, nowMs);
      return;
    }
    const errorMs = Math.round(responseAt - firstContact());
    const bonus = Math.abs(errorMs) <= 120 ? 40 : Math.abs(errorMs) <= 250 ? 20 : 0;
    finish({ status: 'correct', points: 60 + bonus, timingErrorMs: errorMs }, nowMs);
  };

  const judgeFirst = (pickedIndex: number, responseAt: number, nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'firstArrival') return;
    const leadMs = Math.round(firstContact() - responseAt);
    const timing = ballTimings()[trial.response.answerIndex];
    const durationMs = timing ? timing.contactAt - timing.launchAt : 1000;
    if (pickedIndex === trial.response.answerIndex) finish({ status: 'correct', points: 60 + leadBonus(leadMs, durationMs), leadMs }, nowMs);
    else finish({ status: 'wrong', points: 0, leadMs }, nowMs);
  };

  const judgeTracker = (nowMs: number) => {
    const trial = current();
    if (!trial || trial.response.kind !== 'track') return;
    const targets = trial.response.targets;
    const found = picks.filter(pick => targets.includes(pick)).length;
    const of = targets.length;
    const status: TrialStatus = found === of ? 'perfect' : found > 0 ? 'good' : 'wrong';
    finish({ status, points: Math.round((100 * found) / of), found, of }, nowMs);
  };

  const tick = (nowMs: number): VisionSessionSnapshot => {
    if (!started || phase === 'paused' || phase === 'done') return snapshot();
    const trial = current();
    if (!trial) {
      phase = 'done';
      return snapshot();
    }
    if (phase === 'feedback') {
      if (nowMs >= feedbackUntil) {
        index += 1;
        beginTrial(nowMs);
      }
      return snapshot();
    }
    const contact = firstContact();
    const response = trial.response;
    if (response.kind === 'track') {
      const { moveStartAt, moveEndAt } = trackerTimes();
      if (phase === 'waiting' && nowMs >= releaseAt()) phase = 'highlight';
      if (phase === 'highlight' && moveStartAt !== null && nowMs >= moveStartAt) phase = 'tracking';
      if (phase === 'tracking' && moveEndAt !== null && nowMs >= moveEndAt) {
        phase = 'select';
        answerUntil = nowMs + VISION_RULES.trackerSelectMs;
      }
      if (phase === 'select' && nowMs >= answerUntil) judgeTracker(nowMs);
      return snapshot();
    }
    if (phase === 'waiting' && nowMs >= releaseAt()) phase = 'flight';
    if (phase === 'flight') {
      const grace = (() => {
        switch (response.kind) {
          case 'timing':
            return (input === 'body' ? VISION_RULES.bodyTiming : VISION_RULES.touchTiming).windowMs;
          case 'read':
          case 'firstArrival':
            return VISION_RULES.readGraceMs[input];
          case 'predict':
            return input === 'body' ? VISION_RULES.readGraceMs.body : VISION_RULES.predictGraceMs;
          case 'goNoGo':
            return VISION_RULES.goGraceMs[input];
          case 'color':
            return 200;
          default:
            return 0;
        }
      })();
      if (nowMs > contact + grace) {
        if (response.kind === 'color') {
          phase = 'answer';
          answerUntil = nowMs + VISION_RULES.colorAnswerMs;
        } else if (response.kind === 'goNoGo' && !response.go) {
          finish({ status: 'correctLeave', points: 80 }, nowMs);
        } else {
          finish({ status: 'missed', points: 0 }, nowMs);
        }
      }
    }
    if (phase === 'answer' && nowMs >= answerUntil) finish({ status: 'missed', points: 0 }, nowMs);
    return snapshot();
  };

  const tap = (point: { x: number; y: number }, nowMs: number): VisionSessionSnapshot => {
    lastTap = { ...point, at: nowMs };
    const trial = current();
    if (!started || !trial || input !== 'touch') return snapshot();
    tick(nowMs);
    const response = trial.response;
    if (response.kind === 'track') {
      if (phase !== 'select' || !trial.tracker) return snapshot();
      const movedMs = trial.tracker.moveMs;
      let nearest = -1;
      let best = Infinity;
      for (let ball = 0; ball < trial.tracker.count; ball += 1) {
        const position = trackerPosition(trial.tracker, ball, movedMs);
        const distance = Math.hypot(position.x * viewport.width - point.x, position.y * viewport.height - point.y);
        if (distance < best) {
          best = distance;
          nearest = ball;
        }
      }
      const depth = trackerDepth(trial.tracker, nearest, movedMs);
      const radius = Math.max(18, (0.11 / depth) * (Math.min(viewport.width, viewport.height) / 1.2) * 1.6);
      if (nearest < 0 || best > radius + 24) return snapshot();
      picks = picks.includes(nearest) ? picks.filter(pick => pick !== nearest) : [...picks, nearest];
      if (picks.length >= response.targets.length) judgeTracker(nowMs);
      return snapshot();
    }
    if (phase !== 'flight' || !inFlight(nowMs)) return snapshot();
    switch (response.kind) {
      case 'timing': {
        const now = screenOf(0, nowMs);
        const end = screenOf(0, firstContact());
        const near = (ball: ReturnType<typeof screenOf>) =>
          !!ball && Math.hypot(ball.x - point.x, ball.y - point.y) <= Math.max(VISION_RULES.tapHitPx, ball.radius * 2);
        judgeTiming(nowMs, near(now) || near(end), null, nowMs);
        break;
      }
      case 'read': {
        const axisSide = response.options.includes('left');
        const answer: MoveAnswer = axisSide
          ? point.x < viewport.width / 2
            ? 'left'
            : 'right'
          : point.y < viewport.height * 0.45
            ? 'up'
            : 'down';
        judgeRead(answer, nowMs, nowMs);
        break;
      }
      case 'predict': {
        const hidden = hideAt();
        if (hidden !== null && nowMs < hidden) break;
        judgePredictTap(point, nowMs);
        break;
      }
      case 'goNoGo':
        judgeGo(nowMs, nowMs);
        break;
      case 'firstArrival': {
        let nearest = -1;
        let best = Infinity;
        trial.balls.forEach((_, ballIndex) => {
          const timing = ballTimings()[ballIndex];
          if (nowMs < timing.launchAt) return;
          const ball = screenOf(ballIndex, nowMs);
          if (!ball) return;
          const distance = Math.hypot(ball.x - point.x, ball.y - point.y) - ball.radius;
          if (distance < best) {
            best = distance;
            nearest = ballIndex;
          }
        });
        if (nearest >= 0 && best <= VISION_RULES.pickPx) judgeFirst(nearest, nowMs, nowMs);
        break;
      }
      default:
        break;
    }
    return snapshot();
  };

  const move = (direction: MoveAnswer, startedAtMs: number, nowMs: number): VisionSessionSnapshot => {
    const trial = current();
    if (!started || !trial || input !== 'body') return snapshot();
    tick(nowMs);
    if (phase === 'waiting' && trial.response.kind !== 'track' && trial.response.kind !== 'color') {
      notice = { kind: 'waitForBall', at: nowMs, moved: direction };
      return snapshot();
    }
    if (phase !== 'flight') return snapshot();
    // A move that began before the ball left does not count as a response; the
    // player has to wait for the ball.
    const at = Math.max(startedAtMs, 0);
    if (!inFlight(at)) {
      notice = { kind: 'waitForBall', at: nowMs, moved: direction };
      return snapshot();
    }
    const response = trial.response;
    switch (response.kind) {
      case 'timing':
        judgeTiming(at, null, direction, nowMs);
        break;
      case 'read':
        judgeRead(direction, at, nowMs);
        break;
      case 'predict': {
        const hidden = hideAt();
        if (hidden !== null && at < hidden) {
          notice = { kind: 'waitForVanish', at: nowMs, moved: direction };
          break;
        }
        judgePredictMove(direction, at, nowMs);
        break;
      }
      case 'goNoGo':
        judgeGo(at, nowMs);
        break;
      case 'firstArrival': {
        const answers = response.bodyAnswers;
        if (!answers) break;
        const picked = answers.indexOf(direction);
        if (picked >= 0) judgeFirst(picked, at, nowMs);
        else notice = { kind: 'notThisMove', at: nowMs, moved: direction, options: answers };
        break;
      }
      default:
        break;
    }
    return snapshot();
  };

  const chooseColor = (color: MarkerColor, nowMs: number): VisionSessionSnapshot => {
    const trial = current();
    if (!started || !trial || trial.response.kind !== 'color') return snapshot();
    tick(nowMs);
    if (phase !== 'answer') return snapshot();
    if (color === trial.response.answer) finish({ status: 'correct', points: 100 }, nowMs);
    else finish({ status: 'wrong', points: 0 }, nowMs);
    return snapshot();
  };

  return {
    start: nowMs => {
      started = true;
      index = 0;
      outcomes.length = 0;
      lastOutcome = null;
      beginTrial(nowMs);
    },
    tick,
    tap,
    move,
    chooseColor,
    setViewport: next => {
      viewport = next;
    },
    pause: nowMs => {
      if (!started || phase === 'done' || phase === 'paused') return snapshot();
      if (phase === 'feedback') {
        index += 1;
        beginTrial(nowMs);
        if ((phase as VisionPhase) === 'done') return snapshot();
      }
      phase = 'paused';
      return snapshot();
    },
    resume: nowMs => {
      if (phase !== 'paused') return snapshot();
      // The interrupted ball is played again from a fresh wait.
      beginTrial(nowMs);
      return snapshot();
    },
    snapshot,
  };
};
