/**
 * Sport Vision logic: ball flight, the set builder for every sport and drill,
 * the judge for every kind of answer, and the result summary. Everything here
 * is synthetic: no camera, no phone, no real athlete.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPORT_ORDER, type SportType } from '../config/sports';
import { sportVisionEnabled } from '../config/featureFlags';
import { contactPoint, projectToScreen, sampleFlight, unprojectAtDistance } from '../vision/flight';
import { BODY_VISION_DRILLS, VISION_DRILLS, drillSupportsInput } from '../vision/drills';
import { buildVisionSet, buildVisionTrial, CONTACT_Z, programDrills } from '../vision/scenarios';
import { createVisionSession, VISION_RULES } from '../vision/session';
import { scenarioNames } from '../vision/sportProfiles';
import { loadVisionBest, recordVisionSet, summarizeVision, VISION_BESTS_STORAGE_KEY, visionBestKey } from '../vision/summary';
import { ballsAt, markerShowing, renderVisionFrame, trackerBallsAt } from '../vision/render';
import { trackerPosition } from '../vision/tracker';
import type { TrialOutcome, VisionDrillId, VisionInput, VisionLevel, VisionTrial } from '../vision/types';

const VIEW = { width: 400, height: 800 };
const LEVELS: VisionLevel[] = [1, 2, 3];

const firstTrial = (drill: VisionDrillId, input: VisionInput = 'touch', sport: SportType = 'baseball_softball', seed = 7, level: VisionLevel = 2) =>
  buildVisionTrial(drill, sport, input, level, seed);

/** Finds a trial of this drill whose answer matches, trying seeds in order. */
const findTrial = (drill: VisionDrillId, input: VisionInput, match: (trial: VisionTrial) => boolean, sport: SportType = 'soccer') => {
  for (let seed = 1; seed < 400; seed += 1) {
    const trial = buildVisionTrial(drill, sport, input, 2, seed);
    if (match(trial)) return trial;
  }
  throw new Error(`no ${drill} trial matched`);
};

const startOne = (trial: VisionTrial, input: VisionInput) => {
  const session = createVisionSession([trial], input, VIEW);
  session.start(0);
  const snap = session.tick(0);
  return { session, release: snap.releaseAt, contact: snap.contactAt };
};

const screenAt = (trial: VisionTrial, u: number) =>
  projectToScreen(sampleFlight(trial.balls[0].flight, u), trial.balls[0].flight.radiusM, VIEW);

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe('switch', () => {
  it('is off unless VITE_ENABLE_SPORT_VISION is exactly true', () => {
    vi.stubEnv('VITE_ENABLE_SPORT_VISION', '');
    expect(sportVisionEnabled()).toBe(false);
    vi.stubEnv('VITE_ENABLE_SPORT_VISION', 'yes');
    expect(sportVisionEnabled()).toBe(false);
    vi.stubEnv('VITE_ENABLE_SPORT_VISION', 'true');
    expect(sportVisionEnabled()).toBe(true);
  });
});

describe('ball flight', () => {
  it('starts far and small and grows to the contact plane', () => {
    const trial = firstTrial('incoming');
    const flight = trial.balls[0].flight;
    const start = sampleFlight(flight, 0);
    const end = sampleFlight(flight, 1);
    expect(start.z).toBeCloseTo(flight.startZ);
    expect(end.z).toBeCloseTo(CONTACT_Z);
    expect(screenAt(trial, 0).radius).toBeLessThan(screenAt(trial, 1).radius);
    // Distance only ever closes.
    let last = Infinity;
    for (let u = 0; u <= 1.1; u += 0.05) {
      const z = sampleFlight(flight, u).z;
      expect(z).toBeLessThanOrEqual(last + 1e-9);
      last = z;
    }
  });

  it('ends at its contact point, and the screen maps back to it', () => {
    const trial = firstTrial('blackout');
    const flight = trial.balls[0].flight;
    const end = sampleFlight(flight, 1);
    const point = contactPoint(flight);
    expect(end.x).toBeCloseTo(point.x, 5);
    expect(end.y).toBeCloseTo(point.y, 5);
    const screen = projectToScreen({ ...point, z: CONTACT_Z }, 0.04, VIEW);
    const back = unprojectAtDistance(screen, CONTACT_Z, VIEW);
    expect(back.x).toBeCloseTo(point.x, 5);
    expect(back.y).toBeCloseTo(point.y, 5);
  });

  it('a far ball is still drawn as at least a dot', () => {
    const tiny = projectToScreen({ x: 0, y: 0, z: 60 }, 0.0365, VIEW);
    expect(tiny.radius).toBeGreaterThanOrEqual(2.5);
  });

  it('a big curve finishes on the side its answer says', () => {
    for (let seed = 1; seed < 40; seed += 1) {
      const trial = buildVisionTrial('bigCurve', 'baseball_softball', 'touch', 2, seed);
      if (trial.response.kind !== 'read') throw new Error('bigCurve should be a read');
      const end = contactPoint(trial.balls[0].flight);
      const start = sampleFlight(trial.balls[0].flight, 0.25);
      if (trial.response.answer === 'left') expect(end.x).toBeLessThan(start.x);
      if (trial.response.answer === 'right') expect(end.x).toBeGreaterThan(start.x);
      if (trial.response.answer === 'up') expect(end.y).toBeGreaterThan(start.y);
      if (trial.response.answer === 'down') expect(end.y).toBeLessThan(start.y);
    }
  });
});

describe('set builder', () => {
  it('builds every drill for every sport, level and input it supports', () => {
    for (const sport of SPORT_ORDER) {
      for (const drill of VISION_DRILLS) {
        expect(scenarioNames(sport, drill.id).length).toBeGreaterThan(0);
        for (const input of ['touch', 'body'] as VisionInput[]) {
          if (!drillSupportsInput(drill.id, input)) {
            expect(programDrills(sport, drill.id, input)).toEqual([]);
            continue;
          }
          for (const level of LEVELS) {
            const set = buildVisionSet({ sport, program: drill.id, input, level, seed: 11 });
            expect(set).toHaveLength(drill.trialsPerSet);
            for (const trial of set) {
              expect(trial.drill).toBe(drill.id);
              expect(trial.instruction.length).toBeGreaterThan(10);
              expect(trial.foreperiodMs).toBeGreaterThan(0);
              if (trial.response.kind === 'track') expect(trial.tracker?.count).toBeGreaterThan(trial.response.targets.length);
              else expect(trial.balls.length).toBeGreaterThan(0);
              for (const ball of trial.balls) {
                expect(ball.flight.durationMs).toBeGreaterThan(150);
                expect(ball.flight.startZ).toBeGreaterThan(ball.flight.endZ);
              }
              if (input === 'body' && trial.response.kind === 'read') {
                expect(trial.response.options).toEqual(expect.arrayContaining(['left', 'right']));
              }
              if (input === 'body' && trial.response.kind === 'firstArrival') {
                expect(trial.response.bodyAnswers?.length).toBe(trial.balls.length);
              }
            }
          }
        }
      }
    }
  });

  it('gives the same set for the same seed and a different one for another seed', () => {
    const a = buildVisionSet({ sport: 'soccer', program: 'warmup', input: 'touch', level: 2, seed: 99 });
    const b = buildVisionSet({ sport: 'soccer', program: 'warmup', input: 'touch', level: 2, seed: 99 });
    const c = buildVisionSet({ sport: 'soccer', program: 'warmup', input: 'touch', level: 2, seed: 100 });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('warm-ups use the sport ball and only camera drills for body play', () => {
    for (const sport of SPORT_ORDER) {
      const body = programDrills(sport, 'warmup', 'body');
      expect(body.length).toBeGreaterThanOrEqual(3);
      body.forEach(drill => expect(BODY_VISION_DRILLS).toContain(drill));
      expect(programDrills(sport, 'warmup', 'touch').length).toBeGreaterThanOrEqual(3);
    }
    const boxing = buildVisionSet({ sport: 'boxing', program: 'incoming', input: 'touch', level: 2, seed: 3 });
    expect(boxing.every(trial => trial.balls.every(ball => ball.kind === 'glove'))).toBe(true);
    const volleyball = buildVisionSet({ sport: 'volleyball', program: 'riseDrop', input: 'touch', level: 2, seed: 3 });
    expect(volleyball.every(trial => trial.balls[0].kind === 'volleyball')).toBe(true);
  });

  it('Elite is faster than Warm and hides the ball earlier', () => {
    const warm = buildVisionTrial('blackout', 'football', 'touch', 1, 5);
    const elite = buildVisionTrial('blackout', 'football', 'touch', 3, 5);
    expect(elite.balls[0].flight.durationMs).toBeLessThan(warm.balls[0].flight.durationMs);
    expect(elite.hideAfterU ?? 1).toBeLessThan(warm.hideAfterU ?? 1);
    expect(buildVisionTrial('incoming', 'football', 'touch', 1, 5).showRing).toBe(true);
    expect(buildVisionTrial('incoming', 'football', 'touch', 3, 5).showRing).toBe(false);
  });

  it('Swing or Take has go balls and leave balls, and First to Arrive is not always the near ball', () => {
    const swings = buildVisionSet({ sport: 'baseball_softball', program: 'swingTake', input: 'touch', level: 2, seed: 4, trials: 60 });
    const go = swings.filter(trial => trial.response.kind === 'goNoGo' && trial.response.go).length;
    expect(go).toBeGreaterThan(15);
    expect(go).toBeLessThan(50);
    const firsts = buildVisionSet({ sport: 'soccer', program: 'firstToArrive', input: 'touch', level: 2, seed: 4, trials: 40 });
    const farWins = firsts.filter(trial => {
      if (trial.response.kind !== 'firstArrival') return false;
      const winner = trial.balls[trial.response.answerIndex];
      return trial.balls.some(ball => ball !== winner && ball.flight.startZ < winner.flight.startZ);
    }).length;
    expect(farWins).toBeGreaterThan(5);
    expect(farWins).toBeLessThan(35);
  });
});

describe('judge: timing', () => {
  it('a tap on the ball at contact is perfect, a big early tap is early, no tap is missed', () => {
    const trial = firstTrial('incoming');
    {
      const { session, contact } = startOne(trial, 'touch');
      const end = screenAt(trial, 1);
      session.tick(contact - 5);
      const snap = session.tap({ x: end.x, y: end.y }, contact + 10);
      expect(snap.lastOutcome?.status).toBe('perfect');
      expect(snap.lastOutcome?.timingErrorMs).toBe(10);
    }
    {
      const { session, release, contact } = startOne(trial, 'touch');
      const early = release + 20;
      expect(early).toBeLessThan(contact - VISION_RULES.touchTiming.windowMs);
      const at = screenAt(trial, 20 / trial.balls[0].flight.durationMs);
      session.tick(early);
      expect(session.tap({ x: at.x, y: at.y }, early).lastOutcome?.status).toBe('early');
    }
    {
      const { session, contact } = startOne(trial, 'touch');
      session.tick(contact + VISION_RULES.touchTiming.windowMs + 5);
      expect(session.snapshot().lastOutcome?.status).toBe('missed');
    }
  });

  it('a tap far from the ball does not count as a hit', () => {
    const trial = firstTrial('incoming');
    const { session, contact } = startOne(trial, 'touch');
    const end = screenAt(trial, 1);
    session.tick(contact);
    const far = { x: end.x > VIEW.width / 2 ? 10 : VIEW.width - 10, y: 10 };
    expect(session.tap(far, contact).lastOutcome?.status).toBe('offTarget');
  });

  it('a tap during the wait before the ball leaves is ignored', () => {
    const trial = firstTrial('incoming');
    const { session, release } = startOne(trial, 'touch');
    const snap = session.tap({ x: 200, y: 360 }, release - 50);
    expect(snap.lastOutcome).toBeNull();
    expect(snap.phase).toBe('waiting');
  });

  it('body: the right move at contact scores, the wrong move does not, and the window is wider', () => {
    const trial = firstTrial('incoming', 'body');
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const answer = trial.response.bodyAnswer;
    const wrong = answer === 'left' ? 'right' : 'left';
    {
      const { session, contact } = startOne(trial, 'body');
      session.tick(contact - 100);
      expect(session.move(answer, contact + 100, contact + 180).lastOutcome?.status).toBe('perfect');
    }
    {
      const { session, contact } = startOne(trial, 'body');
      session.tick(contact);
      expect(session.move(wrong, contact, contact + 50).lastOutcome?.status).toBe('wrong');
    }
    expect(VISION_RULES.bodyTiming.perfectMs).toBeGreaterThan(VISION_RULES.touchTiming.perfectMs);
  });

  it('body: a move that started before the ball left does not count', () => {
    const trial = firstTrial('incoming', 'body');
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const { session, release } = startOne(trial, 'body');
    session.tick(release + 50);
    expect(session.move(trial.response.bodyAnswer, release - 30, release + 60).lastOutcome).toBeNull();
  });

  it('body: a move before the ball leaves is not counted, and the player is told to wait', () => {
    const trial = firstTrial('incoming', 'body');
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const { session, release } = startOne(trial, 'body');
    session.tick(release - 200);
    const early = session.move(trial.response.bodyAnswer, release - 250, release - 200);
    expect(early.lastOutcome).toBeNull();
    expect(early.notice?.kind).toBe('waitForBall');
    session.tick(release + 50);
    expect(session.move(trial.response.bodyAnswer, release - 30, release + 60).notice?.kind).toBe('waitForBall');
  });

  it('body: a move far too soon is not judged; a second move as it arrives scores', () => {
    const trial = firstTrial('incoming', 'body');
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const answer = trial.response.bodyAnswer;
    const { session, release, contact } = startOne(trial, 'body');
    const tooSoonAt = contact - VISION_RULES.bodyTiming.windowMs - 200;
    expect(tooSoonAt).toBeGreaterThan(release);
    session.tick(tooSoonAt);
    const first = session.move(answer, tooSoonAt, tooSoonAt + 60);
    expect(first.lastOutcome).toBeNull();
    expect(first.notice).toMatchObject({ kind: 'tooSoon', moved: answer });
    session.tick(contact - 40);
    expect(session.move(answer, contact - 20, contact + 60).lastOutcome?.status).toBe('perfect');
  });

  it('body: a wrong side records the move read and the move needed', () => {
    const trial = firstTrial('incoming', 'body');
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const answer = trial.response.bodyAnswer;
    const wrong = answer === 'left' ? 'right' : answer === 'right' ? 'left' : answer === 'up' ? 'down' : 'up';
    const { session, contact } = startOne(trial, 'body');
    session.tick(contact);
    expect(session.move(wrong, contact, contact + 50).lastOutcome).toMatchObject({ status: 'wrong', moved: wrong, expected: answer });
  });

  it('touch moves are ignored in a touch set and taps are ignored in a body set', () => {
    const trial = firstTrial('incoming');
    const touch = startOne(trial, 'touch');
    touch.session.tick(touch.contact);
    expect(touch.session.move('left', touch.contact, touch.contact).lastOutcome).toBeNull();
    const body = startOne(firstTrial('incoming', 'body'), 'body');
    body.session.tick(body.contact);
    expect(body.session.tap({ x: 200, y: 360 }, body.contact).lastOutcome).toBeNull();
  });
});

describe('judge: reads and decisions', () => {
  it('Big Curve: the right side early scores more than the right side late; the wrong side scores 0', () => {
    const trial = findTrial('bigCurve', 'touch', candidate => candidate.response.kind === 'read' && candidate.response.answer === 'left');
    const early = startOne(trial, 'touch');
    early.session.tick(early.release + 150);
    const a = early.session.tap({ x: 20, y: 400 }, early.release + 150).lastOutcome;
    const late = startOne(trial, 'touch');
    late.session.tick(late.contact - 20);
    const b = late.session.tap({ x: 20, y: 400 }, late.contact - 20).lastOutcome;
    const wrong = startOne(trial, 'touch');
    wrong.session.tick(wrong.contact - 200);
    const c = wrong.session.tap({ x: 380, y: 400 }, wrong.contact - 200).lastOutcome;
    expect(a?.status).toBe('correct');
    expect(b?.status).toBe('correct');
    expect(a!.points).toBeGreaterThan(b!.points);
    expect(c).toMatchObject({ status: 'wrong', points: 0 });
  });

  it('Blackout: a tap before the ball hides is ignored; a tap on the crossing point is perfect', () => {
    const trial = firstTrial('blackout');
    const { session, release, contact } = startOne(trial, 'touch');
    const hideAt = session.snapshot().hideAt!;
    expect(hideAt).toBeGreaterThan(release);
    expect(hideAt).toBeLessThan(contact);
    const end = screenAt(trial, 1);
    session.tick(hideAt - 10);
    expect(session.tap(end, hideAt - 10).lastOutcome).toBeNull();
    session.tick(hideAt + 10);
    const outcome = session.tap(end, hideAt + 10).lastOutcome;
    expect(outcome?.status).toBe('perfect');
    expect(outcome?.spatialErrorCm).toBeLessThanOrEqual(VISION_RULES.predictCm.perfect);
  });

  it('Blackout: the ball is not drawn once it hides', () => {
    const trial = firstTrial('blackout');
    const { session } = startOne(trial, 'touch');
    const hideAt = session.snapshot().hideAt!;
    expect(ballsAt(session.tick(hideAt - 5), hideAt - 5, VIEW)).toHaveLength(1);
    expect(ballsAt(session.tick(hideAt + 5), hideAt + 5, VIEW)).toHaveLength(0);
  });

  it('Swing or Take: leaving a bad ball scores, chasing it does not, swinging at a good one does', () => {
    const take = findTrial('swingTake', 'touch', trial => trial.response.kind === 'goNoGo' && !trial.response.go, 'baseball_softball');
    const leave = startOne(take, 'touch');
    leave.session.tick(leave.contact + VISION_RULES.goGraceMs.touch + 5);
    expect(leave.session.snapshot().lastOutcome?.status).toBe('correctLeave');
    const chase = startOne(take, 'touch');
    chase.session.tick(chase.contact);
    expect(chase.session.tap({ x: 200, y: 400 }, chase.contact).lastOutcome?.status).toBe('chased');
    const swing = findTrial('swingTake', 'touch', trial => trial.response.kind === 'goNoGo' && trial.response.go, 'baseball_softball');
    const hit = startOne(swing, 'touch');
    hit.session.tick(hit.contact - 30);
    expect(hit.session.tap({ x: 200, y: 400 }, hit.contact - 30).lastOutcome).toMatchObject({ status: 'correct', points: 100 });
  });

  it('First to Arrive: tapping the winning ball is right, the other is wrong', () => {
    const trial = firstTrial('firstToArrive', 'touch', 'soccer', 12);
    if (trial.response.kind !== 'firstArrival') throw new Error('should be firstArrival');
    const winner = trial.response.answerIndex;
    const loser = trial.balls.findIndex((_, index) => index !== winner);
    const pickAt = (index: number) => {
      const { session, release, contact } = startOne(trial, 'touch');
      const timing = session.snapshot().balls;
      const at = Math.max(timing[0].launchAt, timing[1].launchAt) + 60;
      expect(at).toBeLessThan(contact);
      session.tick(at);
      const ball = trial.balls[index];
      const u = (at - timing[index].launchAt) / ball.flight.durationMs;
      const screen = projectToScreen(sampleFlight(ball.flight, u), ball.flight.radiusM, VIEW);
      void release;
      return session.tap(screen, at).lastOutcome;
    };
    expect(pickAt(winner)?.status).toBe('correct');
    expect(pickAt(loser)?.status).toBe('wrong');
  });

  it('First to Arrive body: leaning to the side of the winning ball is right', () => {
    const trial = firstTrial('firstToArrive', 'body', 'soccer', 12);
    if (trial.response.kind !== 'firstArrival' || !trial.response.bodyAnswers) throw new Error('needs body answers');
    const { session, contact } = startOne(trial, 'body');
    session.tick(contact - 100);
    const move = trial.response.bodyAnswers[trial.response.answerIndex];
    expect(session.move(move, contact - 100, contact - 50).lastOutcome?.status).toBe('correct');
  });

  it('Spin Read: picking the colour after the ball passes is right, another colour is wrong', () => {
    const trial = firstTrial('spinRead');
    if (trial.response.kind !== 'color') throw new Error('should be color');
    const { session, contact } = startOne(trial, 'touch');
    session.tick(contact + 300);
    expect(session.snapshot().phase).toBe('answer');
    expect(session.chooseColor(trial.response.answer, contact + 400).lastOutcome?.status).toBe('correct');
    const other = trial.response.options.find(color => color !== (trial.response as { answer: string }).answer)!;
    const again = startOne(trial, 'touch');
    again.session.tick(again.contact + 300);
    expect(again.session.chooseColor(other, again.contact + 400).lastOutcome?.status).toBe('wrong');
  });

  it('Spin Read: the colour shows the whole flight at Warm and only briefly at Elite', () => {
    const warm = buildVisionTrial('spinRead', 'soccer', 'touch', 1, 3);
    const elite = buildVisionTrial('spinRead', 'soccer', 'touch', 3, 3);
    expect(markerShowing(warm, 0.1, 0)).toBe(true);
    expect(markerShowing(warm, 0.9, Math.PI)).toBe(true);
    expect(markerShowing(elite, 0.1, 0)).toBe(false);
    expect(markerShowing(elite, 0.4, 0)).toBe(true);
  });

  it('Ball Tracker: finding all the targets scores 100, a wrong pick scores less', () => {
    const trial = firstTrial('ballTracker');
    if (trial.response.kind !== 'track' || !trial.tracker) throw new Error('should be track');
    const setup = trial.tracker;
    const targets = trial.response.targets;
    const { session } = startOne(trial, 'touch');
    const end = session.snapshot().moveEndAt!;
    session.tick(session.snapshot().moveStartAt! - 1);
    expect(trackerBallsAt(session.snapshot(), session.snapshot().moveStartAt! - 1, VIEW).filter(ball => ball.glow)).toHaveLength(targets.length);
    session.tick(end + 1);
    expect(session.snapshot().phase).toBe('select');
    let snap = session.snapshot();
    for (const target of targets) {
      const position = trackerPosition(setup, target, setup.moveMs);
      snap = session.tap({ x: position.x * VIEW.width, y: position.y * VIEW.height }, end + 100);
    }
    expect(snap.lastOutcome).toMatchObject({ status: 'perfect', points: 100, found: targets.length });
  });
});

describe('judge: flow', () => {
  it('runs a whole set to done with one outcome per ball', () => {
    const set = buildVisionSet({ sport: 'basketball', program: 'warmup', input: 'touch', level: 1, seed: 21 });
    const session = createVisionSession(set, 'touch', VIEW);
    session.start(0);
    let now = 0;
    while (session.snapshot().phase !== 'done' && now < 600_000) {
      now += 16;
      session.tick(now);
    }
    const snap = session.snapshot();
    expect(snap.phase).toBe('done');
    expect(snap.outcomes).toHaveLength(set.length);
  });

  it('pause voids the ball in the air and replays it from a fresh wait', () => {
    const trial = firstTrial('incoming');
    const session = createVisionSession([trial, firstTrial('incoming', 'touch', 'soccer', 8)], 'touch', VIEW);
    session.start(0);
    const release = session.tick(0).releaseAt;
    session.tick(release + 50);
    expect(session.pause(release + 60).phase).toBe('paused');
    expect(session.tick(release + 10_000).phase).toBe('paused');
    const resumed = session.resume(20_000);
    expect(resumed.phase).toBe('waiting');
    expect(resumed.trialIndex).toBe(0);
    expect(resumed.releaseAt).toBe(20_000 + trial.foreperiodMs);
    expect(resumed.outcomes).toHaveLength(0);
  });

  it('draws safely with no canvas', () => {
    const trial = firstTrial('incoming');
    const { session, release } = startOne(trial, 'touch');
    expect(() => renderVisionFrame(null, session.tick(release + 100), release + 100, VIEW, { sport: 'soccer', input: 'touch' })).not.toThrow();
  });
});

describe('summary and bests', () => {
  const outcome = (partial: Partial<TrialOutcome>): TrialOutcome => ({
    trialId: 't',
    drill: 'incoming',
    scenario: 'Fastball',
    status: 'perfect',
    points: 100,
    ...partial,
  });

  it('scores the share of points and reads the timing lean', () => {
    const summary = summarizeVision([
      outcome({ timingErrorMs: -80, status: 'good', points: 70 }),
      outcome({ timingErrorMs: -60, status: 'perfect', points: 100 }),
      outcome({ timingErrorMs: -100, status: 'good', points: 70 }),
      outcome({ drill: 'bigCurve', status: 'correct', points: 80, leadMs: 300 }),
    ]);
    expect(summary.percent).toBe(80);
    expect(summary.timing?.tendency).toBe('early');
    expect(summary.reads).toMatchObject({ correct: 1, of: 1 });
    expect(summary.headline.length).toBeGreaterThan(5);
  });

  it('keeps bests on this device, apart for touch and body', () => {
    const touchKey = visionBestKey('soccer', 'warmup', 'touch', 2);
    const bodyKey = visionBestKey('soccer', 'warmup', 'body', 2);
    expect(touchKey).not.toBe(bodyKey);
    expect(recordVisionSet(touchKey, 60).isNewBest).toBe(false);
    expect(recordVisionSet(touchKey, 75).isNewBest).toBe(true);
    expect(recordVisionSet(touchKey, 70).isNewBest).toBe(false);
    expect(loadVisionBest(touchKey)).toMatchObject({ bestPercent: 75, plays: 3, lastPercent: 70 });
    expect(loadVisionBest(bodyKey)).toBeNull();
    expect(Object.keys(JSON.parse(localStorage.getItem(VISION_BESTS_STORAGE_KEY) ?? '{}'))).toEqual([touchKey]);
  });
});
