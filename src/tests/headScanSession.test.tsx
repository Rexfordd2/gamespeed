/**
 * Scan Check by head turn inside the body session. Camera, tracker and frame
 * clock are fakes and the pose frames are made up; this checks the wiring and
 * the privacy promises, not a real phone.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import { headPose, type HeadPoseInput } from './fixtures/headPose';

const tracker = vi.hoisted(() => ({ get: vi.fn<() => Promise<unknown>>(), dispose: vi.fn() }));
const sound = vi.hoisted(() => ({ play: vi.fn() }));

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

vi.mock('../components/Game', () => ({ Game: () => <div data-testid="touch-or-lean-game" /> }));
vi.mock('../utils/soundCues', async importOriginal => ({
  ...(await importOriginal<typeof import('../utils/soundCues')>()),
  playSoundCue: sound.play,
}));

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

let pose: HeadPoseInput = {};
const fakeLandmarker = () => ({ detectForVideo: vi.fn(() => ({ landmarks: [headPose(pose)] })) });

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

function renderSession(headScan: boolean, mode: 'peripheralPulse' | 'swipeStrike' = 'peripheralPulse') {
  return render(
    <ThemeProvider theme={jungleTheme}>
      <BodySwipeSession
        sensitivity="medium"
        headScan={headScan}
        gameProps={{ mode, selectedSport: 'football' as never, onGameOver, onMainMenu }}
      />
    </ThemeProvider>,
  );
}

async function startScan() {
  getUserMedia.mockResolvedValue(camera.stream);
  tracker.get.mockResolvedValue(fakeLandmarker());
  turnOn();
  await flush();
  runFrames(150);
}

const LONGEST_WAIT = 0.99;

let camera = fakeStream();

beforeEach(() => {
  pose = {};
  camera = fakeStream();
  onGameOver.mockReset();
  onMainMenu.mockReset();
  sound.play.mockReset();
});

describe('Scan Check by head turn in the body session', () => {
  it('the setup says who it is for, how to stand, what it measures and that nothing is kept', () => {
    renderSession(true);
    const intro = screen.getByTestId('head-scan-intro');
    expect(intro.textContent).toMatch(/18 or over/);
    expect(intro.textContent).toMatch(/Clear a safe space/);
    expect(intro.textContent).toMatch(/comfortable turn is enough/i);
    expect(intro.textContent).toMatch(/Never force your neck/);
    expect(intro.textContent).toMatch(/Pause or Exit at any time/);
    expect(intro.textContent).toMatch(/does not measure eye gaze, peripheral vision or attention/);
    expect(intro.textContent).toMatch(/Nothing is recorded, saved or sent/);
    expect(screen.getByRole('radio', { name: 'Visual only' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Sound and visual' }));
    expect(screen.getByRole('radio', { name: 'Sound and visual' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: /practice cues/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Harder as it goes/ })).toBeTruthy();
  });

  it('asks for video only, never the microphone', async () => {
    renderSession(true);
    await startScan();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  });

  it('goes from the still reading to the head-turn screen with Pause and Exit on screen', async () => {
    renderSession(true);
    await startScan();
    expect(screen.getByTestId('head-scan-check')).toBeTruthy();
    expect(screen.getByText(/Camera on · nothing is recorded/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exit' })).toBeTruthy();
    expect(screen.queryByTestId('touch-or-lean-game')).toBeNull();
  });

  it.each([
    ['left', 0],
    ['right', 0.99],
  ] as const)('a correct head turn after a %s cue shows a camera-estimated time', async (side, sideRoll) => {
    // Each round draws its wait, then its side. Use the longest wait, so the
    // cue comes after startScan returns. At 2.0 to 2.3 s it was already on screen
    // and nearly out of time by then, and the turn rightly counted as missed.
    let draws = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => (draws++ % 2 === 0 ? LONGEST_WAIT : sideRoll));
    renderSession(true);
    await startScan();
    let cue: string | null = null;
    for (let i = 0; i < 400 && !cue; i += 1) {
      runFrames(1);
      cue = screen.queryByTestId('head-scan-cue')?.getAttribute('aria-label') ?? null;
    }
    expect(cue).toBe(`Cue on the ${side}`);
    runFrames(9);
    pose = { yawDeg: side === 'left' ? -25 : 25 };
    runFrames(10);
    expect(screen.getByTestId('head-scan-big').textContent).toMatch(/^\d+ ms$/);
  });

  it('pause stops scoring and resume takes a new still reading', async () => {
    renderSession(true);
    await startScan();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByTestId('head-scan-big').textContent).toBe('Paused');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.getByTestId('head-scan-big').textContent).toBe('Face the phone');
  });

  it('exit turns the camera off and goes back to the menu', async () => {
    renderSession(true);
    await startScan();
    fireEvent.click(screen.getByRole('button', { name: 'Exit' }));
    expect(camera.track.stop).toHaveBeenCalled();
    expect(onMainMenu).toHaveBeenCalled();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
  });

  it('leaving the screen turns the camera off', async () => {
    renderSession(true);
    await startScan();
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(camera.track.stop).toHaveBeenCalled();
    expect(screen.queryByTestId('head-scan-check')).toBeNull();
  });

  it('a finished round shows a summary, turns the camera off and saves nothing', async () => {
    renderSession(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /practice cues/ }));
    await startScan();
    // Never turning: every cue is missed.
    runFrames(2400);
    const summary = screen.getByTestId('head-scan-summary');
    expect(summary.textContent).toMatch(/Correct responses0 of 10/);
    expect(summary.textContent).toMatch(/Missed cues10/);
    expect(summary.textContent).toMatch(/This summary is not saved/);
    expect(summary.textContent).not.toMatch(/diagnos|deficit|impair|percentile/i);
    expect(camera.track.stop).toHaveBeenCalled();
    expect(onGameOver).not.toHaveBeenCalled();
    expect(screen.queryByText(/Camera on · nothing is recorded/)).toBeNull();
    expect(getMovementRuntimeCounts()).toEqual({ trackingLoops: 0, cameraTracks: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(screen.getByTestId('head-scan-intro')).toBeTruthy();
  });

  it('sound-assisted cues play the tone from the cue side; visual-only plays none', async () => {
    renderSession(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Sound and visual' }));
    await startScan();
    for (let i = 0; i < 400 && sound.play.mock.calls.length === 0; i += 1) runFrames(1);
    expect(['left', 'right']).toContain(sound.play.mock.calls[0]?.[0]);
    cleanup();
    sound.play.mockReset();
    camera = fakeStream();
    renderSession(true);
    await startScan();
    runFrames(400);
    expect(sound.play).not.toHaveBeenCalled();
  });

  it('does not keep the head points: the preview-only readout stays hidden without its address flag', async () => {
    renderSession(true);
    await startScan();
    expect(screen.queryByTestId('head-scan-diagnostics')).toBeNull();
  });

  it('with the switch off, a body Peripheral Pulse keeps the existing lean-and-jump Scan check', async () => {
    renderSession(false);
    expect(screen.queryByTestId('head-scan-intro')).toBeNull();
    await startScan();
    runFrames(150);
    expect(screen.queryByTestId('head-scan-check')).toBeNull();
    // The earlier body play: countdown, then the normal round.
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('other body modes never get the head-turn screen', () => {
    renderSession(true, 'swipeStrike');
    expect(screen.queryByTestId('head-scan-intro')).toBeNull();
  });
});
