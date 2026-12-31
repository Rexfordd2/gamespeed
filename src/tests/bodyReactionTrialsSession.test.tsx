/**
 * Body Reaction Benchmark trials inside the body session: the trial screen
 * replaces the touch round only with its switch on. Camera, tracker and frame clock are
 * fakes; this checks the wiring, not a real phone.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';

const tracker = vi.hoisted(() => ({ get: vi.fn<() => Promise<unknown>>(), dispose: vi.fn() }));

vi.mock('../input/poseLandmarker', () => {
  let last = 0;
  return {
    getPoseLandmarker: () => tracker.get(),
    disposePoseLandmarker: () => tracker.dispose(),
    nextVideoTimestampMs: (now: number) => {
      last = Math.max(last + 1, Math.round(now));
      return last;
    },
  };
});

vi.mock('../components/Game', () => ({ Game: () => null }));

import { BodySwipeSession } from '../components/BodySwipeSession';
import { getMovementRuntimeCounts, resetMovementRuntimeForTests } from '../input/movementDiagnostics';

type Listener = () => void;

function fakeStream() {
  const listeners: Listener[] = [];
  const track = {
    stop: vi.fn(),
    addEventListener: (_: string, listener: Listener) => listeners.push(listener),
    removeEventListener: (_: string, listener: Listener) => {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  return { stream, track, end: () => listeners.slice().forEach(listener => listener()) };
}

function standingPose() {
  const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  points[11] = { x: 0.6, y: 0.36, visibility: 0.9 };
  points[12] = { x: 0.4, y: 0.36, visibility: 0.9 };
  points[23] = { x: 0.6, y: 0.66, visibility: 0.9 };
  points[24] = { x: 0.4, y: 0.66, visibility: 0.9 };
  return points;
}

const fakeLandmarker = () => ({ detectForVideo: vi.fn(() => ({ landmarks: [standingPose()] })) });

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let clock = 0;
let mediaTime = 0;
const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>();

function runFrames(count: number) {
  for (let i = 0; i < count; i += 1) {
    clock += 34;
    mediaTime += 0.034;
    const pending = [...frames.values()];
    frames.clear();
    act(() => {
      pending.forEach(callback => callback(clock));
    });
  }
}

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });
};

const turnOn = () => fireEvent.click(screen.getByRole('button', { name: /Turn on camera/ }));

beforeEach(() => {
  resetMovementRuntimeForTests();
  frames.clear();
  clock = 0;
  mediaTime = 0;
  getUserMedia.mockReset();
  tracker.get.mockReset();
  tracker.dispose.mockReset();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frameId += 1;
    frames.set(frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  // The test DOM has no real video, so the session sees a ready 640 px camera picture.
  Object.defineProperty(HTMLVideoElement.prototype, 'readyState', { configurable: true, get: () => 4 });
  Object.defineProperty(HTMLVideoElement.prototype, 'currentTime', { configurable: true, get: () => mediaTime, set: () => undefined });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 });
  const sources = new WeakMap<object, unknown>();
  Object.defineProperty(HTMLVideoElement.prototype, 'srcObject', {
    configurable: true,
    get(this: object) {
      return sources.get(this) ?? null;
    },
    set(this: object, value: unknown) {
      sources.set(this, value);
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const key of ['readyState', 'currentTime', 'videoWidth', 'srcObject']) {
    delete (HTMLVideoElement.prototype as unknown as Record<string, unknown>)[key];
  }
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});

const onGameOver = vi.fn();
const onMainMenu = vi.fn();

function renderTrialSession(reactionTrials: boolean, mode: 'reactionBenchmark' | 'swipeStrike' = 'reactionBenchmark') {
  return render(
    <ThemeProvider theme={jungleTheme}>
      <BodySwipeSession
        sensitivity="medium"
        reactionTrials={reactionTrials}
        gameProps={{ mode, selectedSport: 'football' as never, onGameOver, onMainMenu }}
      />
    </ThemeProvider>,
  );
}

describe('body session with reaction trials', () => {
  it('offers simple or choice trials and says results are camera estimates', () => {
    renderTrialSession(true);
    expect(screen.getByRole('radio', { name: /Simple/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: /Choice/ }));
    expect(screen.getByRole('radio', { name: /Choice/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/camera estimates, kept apart from touch/)).toBeTruthy();
  });

  it('goes straight from the still reading to the trial screen, with no countdown', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderTrialSession(true);
    turnOn();
    await flush();
    runFrames(120);
    expect(screen.getByTestId('body-reaction-trials')).toBeTruthy();
    expect(screen.queryByText(/^3$/)).toBeNull();
    expect(screen.getByTestId('body-trial-big').textContent).toMatch(/Wait|Middle|LEFT|RIGHT|JUMP|GO|ms/);
  });

  it('leaving the screen during trials turns the camera off and saves nothing', async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderTrialSession(true);
    turnOn();
    await flush();
    runFrames(120);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(screen.queryByTestId('body-reaction-trials')).toBeNull();
    expect(screen.getByText(/That round was not saved/)).toBeTruthy();
    expect(onGameOver).not.toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it('exit from the trial screen turns the camera off and goes back', async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderTrialSession(true);
    turnOn();
    await flush();
    runFrames(120);
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(camera.track.stop).toHaveBeenCalled();
    expect(onMainMenu).toHaveBeenCalled();
  });

  it('with the switch off, the body Reaction Benchmark keeps its earlier countdown and round', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderTrialSession(false);
    expect(screen.queryByRole('radio', { name: /Simple/ })).toBeNull();
    turnOn();
    await flush();
    runFrames(120);
    expect(screen.queryByTestId('body-reaction-trials')).toBeNull();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('other body modes never get the trial screen', () => {
    renderTrialSession(true, 'swipeStrike');
    expect(screen.queryByRole('radio', { name: /Simple/ })).toBeNull();
  });
});
