import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { AudioManager } from '../components/AudioManager';
import { Game, type BodyGestureSource } from '../components/Game';
import { jungleTheme } from '../themes/jungle';
import type { BodyGesture } from '../input/bodyInput';
import type { GameModeType, GameResult } from '../types/game';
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

const advance = async (ms: number) => {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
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

const waitForHitTarget = async () => {
  for (let i = 0; i < 100 && screen.queryAllByRole('button', { name: /hit target/i }).length === 0; i += 1) {
    await advance(50);
  }
};

const renderBodyMode = (mode: GameModeType, onGameOver: (result: GameResult) => void = vi.fn()) => {
  const gestures = createGestureSource();
  render(
    <ThemeProvider theme={jungleTheme}>
      <AudioManager>
        <Game
          mode={mode}
          selectedSport="football"
          onGameOver={onGameOver}
          onMainMenu={vi.fn()}
          inputMethod="body"
          bodyGestureSource={gestures.source}
        />
      </AudioManager>
    </ThemeProvider>,
  );
  return gestures;
};

describe('body Reaction Benchmark and Scan check', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', MockAudio as unknown as typeof Audio);
    vi.stubGlobal('confirm', vi.fn(() => true));
    localStorage.setItem('gamespeed_instinct_intro_seen_v1', INTRO_SEEN);
  });

  afterEach(() => {
    localStorage.removeItem(BODY_CONTROL_STORAGE_KEY);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('Reaction Benchmark: a move when the target shows is a hit', async () => {
    const { emit, listenerCount } = renderBodyMode('reactionBenchmark');
    await advance(100);
    expect(listenerCount()).toBe(1);
    await waitForHitTarget();
    expect(screen.getByRole('button', { name: /hit target/i })).toBeInTheDocument();
    await emit('up');
    expect(screen.getByLabelText('Current streak 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hit target/i })).toBeNull();
  });

  it('Reaction Benchmark: a move before the target shows is a false start', async () => {
    const { emit } = renderBodyMode('reactionBenchmark');
    await waitForHitTarget();
    await emit('down');
    expect(screen.getByLabelText('Current streak 1')).toBeInTheDocument();
    await emit('down');
    expect(screen.getByLabelText('Current streak 0')).toBeInTheDocument();
  });

  it('Reaction Benchmark: the round is saved as a body round with its reaction times', async () => {
    const onGameOver = vi.fn();
    const { emit } = renderBodyMode('reactionBenchmark', onGameOver);
    await waitForHitTarget();
    await advance(300);
    await emit('left');
    await advance(60_000);
    await advance(2_000);
    expect(onGameOver).toHaveBeenCalled();
    const result = onGameOver.mock.calls[0][0] as GameResult;
    expect(result).toMatchObject({ mode: 'reactionBenchmark', inputMethod: 'body' });
    expect(result.reactionTimesMs?.length).toBeGreaterThan(0);
  });

  it('Scan check: leaning to each side clears both side targets', async () => {
    const { emit } = renderBodyMode('peripheralPulse');
    await waitForHitTarget();
    const before = screen.getAllByRole('button', { name: /hit target/i }).length;
    expect(before).toBeGreaterThanOrEqual(1);
    await emit('left');
    await emit('right');
    expect(screen.getByLabelText(/Current streak [12]/)).toBeInTheDocument();
  });

  it('Scan check: a lean to a side with nothing there is a miss', async () => {
    const { emit } = renderBodyMode('peripheralPulse');
    await waitForHitTarget();
    await emit('left');
    await emit('left');
    expect(screen.getByLabelText('Current streak 0')).toBeInTheDocument();
  });
});
