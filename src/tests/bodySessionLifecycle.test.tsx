/**
 * Movement engine hardening: camera lifecycle of the body session (Swipe
 * Strike, Reaction Benchmark, Scan check). Camera, tracker and frame clock are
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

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

function renderSession() {
  return render(
    <ThemeProvider theme={jungleTheme}>
      <BodySwipeSession
        sensitivity="medium"
        gameProps={{ mode: 'swipeStrike', selectedSport: 'football' as never, onGameOver: vi.fn(), onMainMenu: vi.fn() }}
      />
    </ThemeProvider>,
  );
}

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

describe('body session camera lifecycle', () => {
  it('turns the camera off if the screen closes while the permission prompt is open', async () => {
    const permission = deferred<MediaStream>();
    getUserMedia.mockReturnValueOnce(permission.promise);
    const view = renderSession();
    turnOn();
    view.unmount();
    const camera = fakeStream();
    await act(async () => {
      permission.resolve(camera.stream);
      await Promise.resolve();
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it('leaving while the tracker loads frees the camera and the tracker', async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    const load = deferred<unknown>();
    tracker.get.mockReturnValue(load.promise);
    const view = renderSession();
    turnOn();
    await flush();
    view.unmount();
    await act(async () => {
      load.resolve(fakeLandmarker());
      await Promise.resolve();
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(tracker.dispose).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it('a failed tracker load says so, and turning the camera on again can succeed', async () => {
    const firstCamera = fakeStream();
    getUserMedia.mockResolvedValueOnce(firstCamera.stream).mockResolvedValueOnce(fakeStream().stream);
    tracker.get.mockResolvedValueOnce(null).mockResolvedValueOnce(fakeLandmarker());
    renderSession();
    turnOn();
    await flush();
    expect(screen.getByText(/body tracker could not load/)).toBeTruthy();
    expect(firstCamera.track.stop).toHaveBeenCalled();
    turnOn();
    await flush();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
  });

  it('going to the background stops the camera and the loop', async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderSession();
    turnOn();
    await flush();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
    expect(screen.getByText(/camera turned off because you left the screen/)).toBeTruthy();
  });

  it('a camera track ended from outside stops the session with a message', async () => {
    const camera = fakeStream();
    getUserMedia.mockResolvedValue(camera.stream);
    tracker.get.mockResolvedValue(fakeLandmarker());
    renderSession();
    turnOn();
    await flush();
    act(() => camera.end());
    expect(screen.getByText(/The camera stopped/)).toBeTruthy();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it('normal pose frames never restart the camera or the tracker', async () => {
    getUserMedia.mockResolvedValue(fakeStream().stream);
    const landmarker = fakeLandmarker();
    tracker.get.mockResolvedValue(landmarker);
    renderSession();
    turnOn();
    await flush();
    runFrames(200);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(tracker.get).toHaveBeenCalledTimes(1);
    expect(tracker.dispose).not.toHaveBeenCalled();
    expect(landmarker.detectForVideo.mock.calls.length).toBeGreaterThan(150);
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 1, cameraTracks: 1 });
    expect(frames.size).toBe(1);
  });
});
