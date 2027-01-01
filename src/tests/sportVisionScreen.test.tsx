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
    // The move check comes first; the set starts on the button.
    expect(screen.getByTestId('sport-vision-practice')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('practice-start'));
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

  const readyAt = (lane: -1 | 0 | 1, extra: Partial<MovementEngineState> = {}) =>
    ({ status: 'ready', lane, jump: false, squat: false, ...extra }) as unknown as MovementEngineState;

  const mount = (trial = buildVisionTrial('incoming', 'soccer', 'body', 2, 5)) => {
    let push: ((frame: TrialCameraFrame) => void) | null = null;
    const onLargePreview = vi.fn();
    render(
      <ThemeProvider theme={jungleTheme}>
        <SportVisionPlay
          trials={[trial]}
          input="body"
          sport="soccer"
          onFinished={() => {}}
          onExit={() => {}}
          subscribeFrames={listener => {
            push = listener;
            return () => {
              push = null;
            };
          }}
          onLargePreview={onLargePreview}
        />
      </ThemeProvider>,
    );
    return { trial, push: (frame: TrialCameraFrame) => act(() => push?.(frame)), onLargePreview };
  };

  it('the move check lights each move as the camera reads it, with the camera picture large', () => {
    const { trial, push, onLargePreview } = mount();
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    const needed = trial.response.bodyAnswer;
    expect(onLargePreview).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('practice-start')).toHaveTextContent('Skip and start');
    push({ nowMs: clock, mediaTimeS: 0, state: { status: 'calibrating' } as unknown as MovementEngineState, event: null });
    expect(screen.getByTestId('sport-vision-tracking')).toHaveTextContent('hold still');
    const event = { direction: needed, startedAtMs: clock, detectedAtMs: clock + 50 } as unknown as MovementEventV2;
    push({ nowMs: clock + 50, mediaTimeS: 0, state: readyAt(needed === 'left' ? -1 : 1), event });
    expect(screen.getByTestId(`practice-move-${needed}`)).toHaveAttribute('data-done', 'true');
    expect(screen.getByTestId('practice-read')).toHaveTextContent('come back to the middle');
    expect(screen.getByTestId('practice-start')).toHaveTextContent('Start the set');
    fireEvent.click(screen.getByTestId('practice-start'));
    expect(screen.getByTestId('sport-vision-play')).toBeInTheDocument();
    expect(onLargePreview).toHaveBeenLastCalledWith(false);
  });

  it('during play the chip shows what the camera sees, and a move before the ball leaves is explained', () => {
    const { trial, push } = mount();
    if (trial.response.kind !== 'timing') throw new Error('incoming should be timing');
    fireEvent.click(screen.getByTestId('practice-start'));
    const start = clock;
    push({ nowMs: start + 10, mediaTimeS: 0, state: readyAt(0), event: null });
    expect(screen.getByTestId('sport-vision-tracking')).toHaveTextContent('Camera sees you');
    const event = { direction: trial.response.bodyAnswer, startedAtMs: start + 20, detectedAtMs: start + 60 } as unknown as MovementEventV2;
    push({ nowMs: start + 60, mediaTimeS: 0, state: readyAt(trial.response.bodyAnswer === 'left' ? -1 : 1), event });
    expect(screen.getByTestId('sport-vision-notice')).toHaveTextContent('before the ball left');
  });

  it('while the stance is being read again, play waits with the right words', () => {
    const { push } = mount();
    fireEvent.click(screen.getByTestId('practice-start'));
    const start = clock;
    const calibrating = { status: 'calibrating' } as unknown as MovementEngineState;
    push({ nowMs: start + 100, mediaTimeS: 0, state: calibrating, event: null });
    push({ nowMs: start + 500, mediaTimeS: 0, state: calibrating, event: null });
    expect(screen.getByRole('alert')).toHaveTextContent('hold still while it reads your stance');
  });
});
