import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { AudioManager } from '../components/AudioManager';
import { Game, type BodyGestureSource } from '../components/Game';
import { jungleTheme } from '../themes/jungle';
import type { BodyGesture } from '../input/bodyInput';
import type { GameResult } from '../types/game';
import { BODY_CONTROL_STORAGE_KEY } from '../utils/ageGate';

vi.mock('../input/poseLandmarker', () => ({
  getPoseLandmarker: vi.fn(async () => null),
  disposePoseLandmarker: vi.fn(),
}));

vi.mock('framer-motion', async () => {
  const ReactLib = await import('react');
  // Cache one component per tag so targets keep the same DOM node between renders.
  const cache = new Map<string, React.ComponentType>();
  const motionOnlyProps = ['initial', 'animate', 'exit', 'transition', 'whileTap', 'whileHover', 'layout'];
  const motion = new Proxy(
    {},
    {
      get: (_, tagName: string) => {
        if (!cache.has(tagName)) {
          cache.set(
            tagName,
            ReactLib.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(({ children, ...props }, ref) => {
              const domProps = { ...props } as Record<string, unknown>;
              motionOnlyProps.forEach(key => delete domProps[key]);
              return ReactLib.createElement(tagName, { ...domProps, ref }, children);
            }) as unknown as React.ComponentType,
          );
        }
        return cache.get(tagName);
      },
    },
  );

  return {
    motion,
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

class MockAudio {
  static rejectPlayback = true;
  public src: string;
  public muted = true;
  public loop = false;
  public preload = 'auto';
  public volume = 1;
  public currentTime = 0;

  constructor(src = '') {
    this.src = src;
  }

  play() {
    if (MockAudio.rejectPlayback) {
      return Promise.reject(new Error('blocked in tests'));
    }
    return Promise.resolve();
  }

  pause() {
    // no-op
  }

  addEventListener() {
    // no-op
  }

  removeEventListener() {
    // no-op
  }
}

const flushMicrotasks = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

const advance = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
};

const renderApp = () => {
  render(
    <AuthProvider>
      <App />
    </AuthProvider>,
  );
};

const getModeStartButton = (modeName: string) => {
  const modeHeading = screen.getByRole('heading', { name: modeName });
  let cursor: HTMLElement | null = modeHeading.parentElement;
  while (cursor && !cursor.querySelector('button')) {
    cursor = cursor.parentElement;
  }
  const modeButton = cursor
    ? within(cursor).queryByRole('button', { name: /^(train|begin benchmark)$/i })
    : null;
  if (!modeButton) throw new Error(`Could not find start button for ${modeName}`);
  return modeButton;
};

const startMode = async (modeName: string) => {
  fireEvent.click(getModeStartButton(modeName));
  await flushMicrotasks();
  await act(async () => {
    vi.advanceTimersByTime(900);
  });
  expect(screen.getByRole('button', { name: /pause game/i })).toBeInTheDocument();
};

const swipeTargetInDirection = (target: HTMLElement, direction: 'left' | 'right' | 'up' | 'down') => {
  fireEvent.pointerDown(target, { pointerId: 1, clientX: 120, clientY: 120 });
  const moveBy =
    direction === 'left'
      ? { clientX: 72, clientY: 120 }
      : direction === 'right'
        ? { clientX: 168, clientY: 120 }
        : direction === 'up'
          ? { clientX: 120, clientY: 72 }
          : { clientX: 120, clientY: 168 };
  fireEvent.pointerUp(target, { pointerId: 1, ...moveBy });
};



const INTRO_SEEN = JSON.stringify({
  reactionBenchmark: true,
  quickTap: true,
  multiTarget: true,
  swipeStrike: true,
  holdTrack: true,
  sequenceMemory: true,
  peripheralPulse: true,
  calmFocus: true,
});

const createGestureSource = () => {
  const listeners = new Set<(gesture: BodyGesture) => void>();
  const source: BodyGestureSource = {
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const emit = async (gesture: BodyGesture) => {
    await act(async () => {
      listeners.forEach(listener => listener(gesture));
    });
  };
  return { source, emit, listenerCount: () => listeners.size };
};

const currentDirection = (): BodyGesture => {
  const target = screen.getByRole('button', { name: /swipe target (left|right|up|down)/i });
  const match = /(left|right|up|down)/i.exec(target.getAttribute('aria-label') ?? '');
  if (!match) throw new Error('no direction on target');
  return match[1].toLowerCase() as BodyGesture;
};

const waitForTarget = async () => {
  for (let i = 0; i < 80 && !screen.queryByRole('button', { name: /swipe target/i }); i += 1) {
    await advance(50);
  }
};

const opposite: Record<BodyGesture, BodyGesture> = { left: 'right', right: 'left', up: 'down', down: 'up' };

const renderBodyGame = (props: { bodyPaused?: boolean; onGameOver?: (result: GameResult) => void } = {}) => {
  const gestures = createGestureSource();
  const onGameOver = props.onGameOver ?? vi.fn();
  const view = render(
    <ThemeProvider theme={jungleTheme}>
      <AudioManager>
        <Game
          mode="swipeStrike"
          selectedSport="football"
          onGameOver={onGameOver}
          onMainMenu={vi.fn()}
          inputMethod="body"
          bodyGestureSource={gestures.source}
          bodyPaused={props.bodyPaused ?? false}
        />
      </AudioManager>
    </ThemeProvider>,
  );
  return { ...gestures, onGameOver, view };
};

describe('body Swipe Strike', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', MockAudio as unknown as typeof Audio);
    vi.stubGlobal('confirm', vi.fn(() => true));
    localStorage.setItem('gamespeed_instinct_intro_seen_v1', INTRO_SEEN);
  });

  afterEach(() => {
    localStorage.removeItem(BODY_CONTROL_STORAGE_KEY);
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('counts a body move in the cued direction as a hit', async () => {
    const { emit } = renderBodyGame();
    await waitForTarget();
    await advance(400);
    await emit(currentDirection());
    expect(screen.getByLabelText('Current streak 1')).toBeInTheDocument();
  });

  it('counts a body move the wrong way as a miss', async () => {
    const { emit } = renderBodyGame();
    await waitForTarget();
    await advance(400);
    await emit(opposite[currentDirection()]);
    expect(screen.getByLabelText('Current streak 0')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /swipe target/i })).toBeNull();
  });

  it('treats a move before the window opens as too early', async () => {
    const { emit } = renderBodyGame();
    // Answer the moment the cue appears.
    await waitForTarget();
    await emit(currentDirection());
    expect(screen.getByLabelText('Current streak 0')).toBeInTheDocument();
  });

  it('ignores finger swipes in a body round', async () => {
    renderBodyGame();
    await waitForTarget();
    await advance(400);
    const direction = currentDirection();
    swipeTargetInDirection(screen.getByRole('button', { name: /swipe target/i }), direction);
    await advance(260);
    expect(screen.getByLabelText('Current streak 0')).toBeInTheDocument();
  });

  it('waits while the player is out of view and carries on after', async () => {
    const gestures = createGestureSource();
    const tree = (bodyPaused: boolean) => (
      <ThemeProvider theme={jungleTheme}>
        <AudioManager>
          <Game
            mode="swipeStrike"
            selectedSport="football"
            onGameOver={vi.fn()}
            onMainMenu={vi.fn()}
            inputMethod="body"
            bodyGestureSource={gestures.source}
            bodyPaused={bodyPaused}
          />
        </AudioManager>
      </ThemeProvider>
    );
    const view = render(tree(false));
    await advance(1200);
    view.rerender(tree(true));
    await flushMicrotasks();
    expect(screen.getByRole('heading', { name: 'Paused' })).toBeInTheDocument();
    view.rerender(tree(false));
    await flushMicrotasks();
    expect(screen.queryByRole('heading', { name: 'Paused' })).toBeNull();
  });

  it('saves the round as a body round', async () => {
    const onGameOver = vi.fn();
    renderBodyGame({ onGameOver });
    await advance(62_000);
    await advance(2_000);
    expect(onGameOver).toHaveBeenCalled();
    expect(onGameOver.mock.calls[0][0]).toMatchObject({ mode: 'swipeStrike', inputMethod: 'body' });
  });

  it('stops listening for moves when the round closes', async () => {
    const { listenerCount, view } = renderBodyGame();
    await advance(100);
    expect(listenerCount()).toBe(1);
    view.unmount();
    expect(listenerCount()).toBe(0);
  });
});

describe('body control on the start screen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', MockAudio as unknown as typeof Audio);
    localStorage.setItem('gamespeed_instinct_intro_seen_v1', INTRO_SEEN);
  });

  afterEach(() => {
    localStorage.removeItem(BODY_CONTROL_STORAGE_KEY);
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('stays hidden while the switch is off, and Swipe Strike plays by touch', async () => {
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'medium' }),
    );
    renderApp();
    expect(screen.queryByTestId('body-control-panel')).toBeNull();
    await startMode('Jaguar Claw');
    expect(screen.queryByTestId('body-swipe-session')).toBeNull();
  });

  it('opens the camera setup for an adult who picked body control', async () => {
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'medium' }),
    );
    renderApp();
    fireEvent.click(getModeStartButton('Jaguar Claw'));
    await flushMicrotasks();
    expect(screen.getByTestId('body-swipe-session')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on camera' })).toBeInTheDocument();
    expect(screen.getByText(/Nothing is recorded or uploaded/)).toBeInTheDocument();
    expect(screen.getByText(/Clear a safe space/)).toBeInTheDocument();
  });

  it('with the head Scan Check switch on, a body Peripheral Pulse opens the head-turn setup', async () => {
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    vi.stubEnv('VITE_ENABLE_HEAD_SCAN_CHECK', 'true');
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'medium' }),
    );
    renderApp();
    fireEvent.click(getModeStartButton('Owl Vision'));
    await flushMicrotasks();
    expect(screen.getByTestId('head-scan-intro')).toBeInTheDocument();
    expect(screen.getByText(/Scan Check by head turn \(experimental\)/)).toBeInTheDocument();
    expect(screen.getByText(/does not measure eye gaze, peripheral vision or attention/)).toBeInTheDocument();
  });

  it('with only body modes on, a body Peripheral Pulse keeps the lean-and-jump Scan check', async () => {
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'medium' }),
    );
    renderApp();
    fireEvent.click(getModeStartButton('Owl Vision'));
    await flushMicrotasks();
    expect(screen.getByTestId('body-swipe-session')).toBeInTheDocument();
    expect(screen.queryByTestId('head-scan-intro')).toBeNull();
    expect(screen.getByText(/Scan check \(beta\)/)).toBeInTheDocument();
  });

  it('keeps body control closed for players under 18', async () => {
    vi.stubEnv('VITE_ENABLE_BODY_MODES', 'true');
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify({ inputMethod: 'body', ageGroup: '13to17', sensitivity: 'medium' }),
    );
    renderApp();
    await startMode('Jaguar Claw');
    expect(screen.queryByTestId('body-swipe-session')).toBeNull();
  });
});
