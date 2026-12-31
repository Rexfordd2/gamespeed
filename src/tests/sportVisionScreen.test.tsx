/**
 * Sport Vision screens: the switch, the age gate for camera play, a full touch
 * set, and camera frames going to the judge. The camera and the frames are
 * made up; this checks the wiring, not a real phone.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import { SportVisionScreen } from '../components/SportVisionScreen';
import { SportVisionPlay } from '../components/SportVisionPlay';
import type { TrialCameraFrame } from '../components/BodyReactionTrials';
import type { BodyControlSettings } from '../types/game';
import { buildVisionTrial } from '../vision/scenarios';
import { VISION_BESTS_STORAGE_KEY } from '../vision/summary';
import type { MovementEngineState, MovementEventV2 } from '../input/movementEngine';

vi.mock('framer-motion', async () => {
  const ReactLib = await import('react');
  const motion = new Proxy(
    {},
    {
      get: (_, tagName: string) =>
        ReactLib.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(({ children, ...props }, ref) =>
          ReactLib.createElement(tagName, { ...props, ref }, children),
        ),
    },
  );
  return { motion, AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</> };
});

vi.mock('../input/poseLandmarker', () => ({
  getPoseLandmarker: vi.fn(async () => null),
  disposePoseLandmarker: vi.fn(),
  nextVideoTimestampMs: (now: number) => Math.round(now),
}));

class QuietAudio {
  src: string;
  muted = true;
  loop = false;
  volume = 1;
  currentTime = 0;
  constructor(src = '') {
    this.src = src;
  }
  play() {
    return Promise.reject(new Error('no audio in tests'));
  }
  pause() {}
  load() {}
  addEventListener() {}
  removeEventListener() {}
}

const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let clock = 1000;

const runFrames = (count: number, step = 50) => {
  for (let i = 0; i < count; i += 1) {
    clock += step;
    const pending = [...frames.values()];
    frames.clear();
    act(() => pending.forEach(callback => callback(clock)));
  }
};

beforeEach(() => {
  frames.clear();
  clock = 1000;
  localStorage.clear();
  vi.stubGlobal('Audio', QuietAudio as unknown as typeof Audio);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frameId += 1;
    frames.set(frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const adult: BodyControlSettings = { inputMethod: 'body', ageGroup: '18plus', sensitivity: 'medium' };
const teen: BodyControlSettings = { inputMethod: 'touch', ageGroup: '13to17', sensitivity: 'medium' };

const renderScreen = (bodyControl?: BodyControlSettings) =>
  render(
    <ThemeProvider theme={jungleTheme}>
      <SportVisionScreen
        selectedSport="baseball_softball"
        onSportChange={() => {}}
        bodyControl={bodyControl}
        onBodyControlChange={() => {}}
        onBack={() => {}}
      />
    </ThemeProvider>,
  );

describe('switch and entry', () => {
  const renderApp = (path = '/') => {
    window.history.replaceState({}, '', path);
    render(
      <AuthProvider>
        <App />
      </AuthProvider>,
    );
  };

  it('shows no Sport Vision entry and ignores its link while the switch is off', () => {
    vi.stubEnv('VITE_ENABLE_SPORT_VISION', '');
    renderApp('/?view=sport-vision');
    expect(screen.queryByTestId('sport-vision-screen')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-sport-vision')).not.toBeInTheDocument();
  });

  it('opens from the home screen when the switch is on', () => {
    vi.stubEnv('VITE_ENABLE_SPORT_VISION', 'true');
    renderApp();
    fireEvent.click(screen.getByTestId('open-sport-vision'));
    expect(screen.getByTestId('sport-vision-screen')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=sport-vision');
  });
});

describe('setup', () => {
  it('plays with taps and shows no camera choice when body modes are off', () => {
    renderScreen(undefined);
    expect(screen.queryByTestId('body-control-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('sport-vision-start')).toHaveTextContent('with taps');
  });

  it('keeps under-18 players on taps: the camera choice is locked', () => {
    renderScreen(teen);
    const bodyButton = screen.getByRole('button', { name: /Body \(camera/ });
    expect(bodyButton).toBeDisabled();
    expect(screen.getByTestId('sport-vision-start')).toHaveTextContent('with taps');
  });

  it('offers the camera to adults, and touch-only drills still play with taps', () => {
    renderScreen(adult);
    expect(screen.getByTestId('sport-vision-start')).toHaveTextContent('with the camera');
    fireEvent.click(screen.getByRole('radio', { name: /^Spin Read/ }));
    expect(screen.getByTestId('sport-vision-start')).toHaveTextContent('with taps');
    expect(screen.getByTestId('sport-vision-drill-detail')).toHaveTextContent('touch only');
  });

  it('shows the sport scenarios for a drill', () => {
    renderScreen(undefined);
    fireEvent.click(screen.getByRole('radio', { name: /^Big Curve/ }));
    expect(screen.getByTestId('sport-vision-drill-detail')).toHaveTextContent('Curveball');
  });

  it('camera play waits for "Turn on camera" before asking for the camera', () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    renderScreen(adult);
    fireEvent.click(screen.getByTestId('sport-vision-start'));
    expect(screen.getByTestId('custom-camera-intro')).toHaveTextContent('18 or over');
    expect(screen.getByTestId('custom-camera-intro')).toHaveTextContent('Nothing is recorded or uploaded');
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe('touch play', () => {
  it('runs a full set with no taps to a result and keeps the best on this device', () => {
    renderScreen(undefined);
    fireEvent.click(screen.getByRole('radio', { name: /^Incoming Read/ }));
    fireEvent.click(screen.getByTestId('sport-vision-start'));
    expect(screen.getByTestId('sport-vision-play')).toBeInTheDocument();
    runFrames(20);
    expect(screen.getByTestId('sport-vision-instruction').textContent?.length).toBeGreaterThan(5);
    runFrames(1200);
    expect(screen.getByTestId('sport-vision-summary')).toHaveTextContent('0%');
    expect(localStorage.getItem(VISION_BESTS_STORAGE_KEY)).toContain('baseball_softball|incoming|touch|1');
  });
});

describe('camera frames', () => {
  const readyState = { status: 'ready' } as unknown as MovementEngineState;
  const lostState = { status: 'no_body' } as unknown as MovementEngineState;

  it('a camera move is judged, and the ball waits while the player is out of view', () => {
    const trial = buildVisionTrial('incoming', 'soccer', 'body', 2, 5);
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    let push: ((frame: TrialCameraFrame) => void) | null = null;
    const subscribeFrames = (listener: (frame: TrialCameraFrame) => void) => {
      push = listener;
      return () => {
        push = null;
      };
    };
    const onFinished = vi.fn();
    render(
      <ThemeProvider theme={jungleTheme}>
        <SportVisionPlay trials={[trial]} input="body" sport="soccer" onFinished={onFinished} onExit={() => {}} subscribeFrames={subscribeFrames} />
      </ThemeProvider>,
    );
    const start = clock;
    const contact = start + trial.foreperiodMs + trial.balls[0].flight.durationMs;

    // Out of view for longer than the grace: the ball waits.
    act(() => push?.({ nowMs: start + 100, mediaTimeS: 0, state: lostState, event: null }));
    act(() => push?.({ nowMs: start + 500, mediaTimeS: 0, state: lostState, event: null }));
    expect(screen.getByRole('alert')).toHaveTextContent('Step back into view');
    act(() => push?.({ nowMs: start + 600, mediaTimeS: 0, state: readyState, event: null }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // The replayed ball starts a fresh wait from the resume.
    const replayContact = start + 600 + (contact - start);
    clock = replayContact - 20;
    const event = { direction: trial.response.bodyAnswer, startedAtMs: replayContact, detectedAtMs: replayContact + 80 } as unknown as MovementEventV2;
    act(() => push?.({ nowMs: replayContact + 80, mediaTimeS: 0, state: readyState, event }));
    expect(screen.getByTestId('sport-vision-feedback')).toHaveTextContent('Perfect');
  });
});
