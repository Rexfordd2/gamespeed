/**
 * Body Reaction Benchmark trial screen with fake camera frames and a fake frame
 * clock: the cue's presentation time, false starts, wrong way, tracking loss,
 * low confidence, repeated moves, sound cues and the finished result. Not a real
 * phone or camera.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import type { MovementEngineState, MovementEventV2 } from '../input/movementEngine';
import type { GameResult } from '../types/game';

const sound = vi.hoisted(() => ({ play: vi.fn() }));
vi.mock('../utils/soundCues', async importOriginal => ({
  ...(await importOriginal<typeof import('../utils/soundCues')>()),
  playSoundCue: (kind: string) => sound.play(kind),
}));
const rounds = vi.hoisted(() => ({ cues: [] as string[] }));
vi.mock('../input/bodyReactionTrials', async importOriginal => {
  const actual = await importOriginal<typeof import('../input/bodyReactionTrials')>();
  return {
    ...actual,
    // Fixed rounds, so each test knows the cue.
    buildBodyTrialRounds: (kind: 'simple' | 'choice') => {
      const built = actual.buildBodyTrialRounds(kind, () => 0.5);
      rounds.cues = built.map(round => round.cue);
      return built;
    },
  };
});

import { BodyReactionTrials, type TrialCameraFrame } from '../components/BodyReactionTrials';

let listener: ((frame: TrialCameraFrame) => void) | null = null;
const raf: FrameRequestCallback[] = [];
let clock = 1000;

function state(over: Partial<MovementEngineState> = {}): MovementEngineState {
  return {
    status: 'ready',
    calibrationProgress: 1,
    lane: 0,
    jump: false,
    squat: false,
    trackingQuality: 'good',
    confidence: 0.9,
    calibration: 'calibrated',
    calibrationStuck: false,
    ...over,
  };
}

function event(direction: MovementEventV2['direction'], over: Partial<MovementEventV2> = {}): MovementEventV2 {
  return {
    schema: 2,
    id: `mv-${clock}`,
    type: direction === 'up' ? 'jump' : direction === 'down' ? 'squat' : 'lean',
    direction,
    startedAtMs: clock,
    detectedAtMs: clock,
    confidence: 0.9,
    calibration: 'calibrated',
    inputSource: 'camera',
    trackingQuality: 'good',
    engineVersion: 'movement-v2',
    ...over,
  } as MovementEventV2;
}

function frame(over: { state?: Partial<MovementEngineState> | null; event?: MovementEventV2 | null } = {}) {
  clock += 33;
  act(() => {
    listener?.({
      nowMs: clock,
      mediaTimeS: over.state === null ? null : clock / 1000 - 0.05,
      state: over.state === null ? null : state(over.state),
      event: over.event ?? null,
    });
    while (raf.length) raf.shift()!(clock);
  });
}

const frames = (ms: number, over: { state?: Partial<MovementEngineState> } = {}) => {
  const end = clock + ms;
  while (clock < end) frame(over);
};

const big = () => screen.getByTestId('body-trial-big').textContent ?? '';
const small = () => screen.getByTestId('body-trial-small').textContent ?? '';

function untilCue() {
  for (let i = 0; i < 400 && !/move now/i.test(small()); i += 1) frame();
  expect(small()).toMatch(/move now/i);
  frame();
}

const onGameOver = vi.fn<(result: GameResult) => void>();
const onFinished = vi.fn();
const onExit = vi.fn();
const onRecalibrate = vi.fn();

function renderTrials(kind: 'simple' | 'choice', cueStyle: 'visual' | 'soundAndVisual' | 'soundOnly' = 'visual') {
  return render(
    <ThemeProvider theme={jungleTheme}>
      <BodyReactionTrials
        kind={kind}
        gameProps={{
          mode: 'reactionBenchmark',
          selectedSport: 'soccer' as never,
          onGameOver,
          onMainMenu: vi.fn(),
          soundTraining: { cueStyle, crowdNoise: 'off' },
        }}
        subscribeFrames={next => {
          listener = next;
          return () => {
            listener = null;
          };
        }}
        readMediaTimeS={() => clock / 1000 - 0.05}
        onRecalibrate={onRecalibrate}
        onExit={onExit}
        onFinished={onFinished}
      />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  clock = 1000;
  raf.length = 0;
  sound.play.mockReset();
  onGameOver.mockReset();
  onFinished.mockReset();
  onExit.mockReset();
  onRecalibrate.mockReset();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    raf.push(cb);
    return raf.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Body Reaction Benchmark trials', () => {
  it('goes from the still reading to the middle, the wait and a large cue', () => {
    renderTrials('choice');
    expect(big()).toBe('Hold still');
    frame({ state: { lane: -1 } });
    expect(big()).toBe('Middle');
    frame();
    expect(big()).toBe('Wait');
    untilCue();
    expect(big()).toMatch(/LEFT|RIGHT|JUMP/);
    expect(screen.getByText(/Not a laboratory reaction time/)).toBeTruthy();
  });

  it('times a valid move from the frame that drew the cue to the move start', () => {
    renderTrials('simple');
    untilCue();
    const cueAt = clock;
    frames(300);
    frame({ event: event('right', { startedAtMs: clock - 33 }) });
    expect(big()).toBe(`${clock - 66 - cueAt} ms`);
  });

  it('calls a move during the wait a false start', () => {
    renderTrials('simple');
    frame();
    frame();
    frames(200);
    frame({ state: { lane: 1 }, event: event('right') });
    expect(big()).toBe('Too early: moved before the cue');
  });

  it('calls a lean held into the cue a false start', () => {
    renderTrials('simple');
    frame();
    frame();
    for (let i = 0; i < 400 && big() === 'Wait'; i += 1) frame({ state: { lane: -1 } });
    frame({ state: { lane: -1 } });
    expect(big()).toBe('Too early: already moving');
  });

  it('calls a choice move the other way wrong', () => {
    renderTrials('choice');
    untilCue();
    const other = rounds.cues[0] === 'left' ? 'right' : 'left';
    frames(300);
    frame({ event: event(other) });
    expect(big()).toBe('Wrong way');
  });

  it('does not time a round when tracking is lost after the cue', () => {
    renderTrials('simple');
    untilCue();
    frames(100);
    frame({ state: { status: 'no_body', trackingQuality: 'lost' } });
    expect(big()).toBe('Lost you');
  });

  it('calls a low-confidence move unclear', () => {
    renderTrials('simple');
    untilCue();
    frames(300);
    frame({ event: event('up', { confidence: 0.2 }) });
    expect(big()).toBe('Unclear move');
  });

  it('counts only the first move of a round', () => {
    renderTrials('simple');
    untilCue();
    frames(300);
    frame({ event: event('left') });
    const first = big();
    frame({ event: event('right') });
    frame({ event: event('up') });
    expect(big()).toBe(first);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('plays the sound on the cue frame, and sound only shows no picture', () => {
    renderTrials('choice', 'soundOnly');
    untilCue();
    expect(sound.play).toHaveBeenCalledWith(rounds.cues[0]);
    expect(big()).toBe('');
    expect(small()).toMatch(/Listen/);
  });

  it('plays a go sound for simple trials with sound and picture', () => {
    renderTrials('simple', 'soundAndVisual');
    untilCue();
    expect(sound.play).toHaveBeenCalledWith('go');
    expect(big()).toBe('GO');
  });

  it('a camera stall after the cue makes the round invalid, not slower', () => {
    renderTrials('simple');
    untilCue();
    for (let i = 0; i < 10; i += 1) frame({ state: null });
    expect(big()).toBe('Camera paused');
  });

  it('retakes the still reading before the cue, and exits', () => {
    renderTrials('simple');
    frame();
    frame();
    fireEvent.click(screen.getByRole('button', { name: 'Take the still reading again' }));
    expect(onRecalibrate).toHaveBeenCalled();
    expect(big()).toBe('Hold still');
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(onExit).toHaveBeenCalled();
  });

  it('hands a body result to the end screen after eight rounds', () => {
    renderTrials('choice', 'soundAndVisual');
    for (let i = 0; i < 8; i += 1) {
      untilCue();
      frames(300);
      frame({ event: event(rounds.cues[i] as MovementEventV2['direction']) });
    }
    frames(1300);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onGameOver).toHaveBeenCalledTimes(1);
    const result = onGameOver.mock.calls[0]![0];
    expect(result).toMatchObject({
      mode: 'reactionBenchmark',
      inputMethod: 'body',
      cueStyle: 'soundAndVisual',
      score: 8,
      misses: 0,
      bodyTrial: { kind: 'choice', valid: 8, directionAccuracyPct: 100, measurement: 'camera_estimated' },
    });
    expect(result.benchmarkScore).toBeUndefined();
  });
});
