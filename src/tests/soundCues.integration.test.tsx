import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { playSoundCue, startCrowdNoise, stopCrowdNoise } from '../utils/soundCues';
import { AuthProvider } from '../context/AuthContext';

vi.mock('../utils/soundCues', async importOriginal => {
  const actual = await importOriginal<typeof import('../utils/soundCues')>();
  return {
    ...actual,
    playSoundCue: vi.fn(),
    primeSoundCues: vi.fn(),
    startCrowdNoise: vi.fn(),
    stopCrowdNoise: vi.fn(),
    setSoundCuesMuted: vi.fn(),
  };
});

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


const SOUND_KEY = 'gamespeed:sound-training:v1';

describe('sound cues in play', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Audio', MockAudio as unknown as typeof Audio);
    vi.stubGlobal('confirm', vi.fn(() => true));
    localStorage.setItem(
      'gamespeed_instinct_intro_seen_v1',
      JSON.stringify({
        reactionBenchmark: true,
        quickTap: true,
        multiTarget: true,
        swipeStrike: true,
        holdTrack: true,
        sequenceMemory: true,
        peripheralPulse: true,
        calmFocus: true,
      }),
    );
  });

  afterEach(() => {
    localStorage.removeItem(SOUND_KEY);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sound-only Swipe Strike hides the direction and calls it by sound', async () => {
    localStorage.setItem(SOUND_KEY, JSON.stringify({ cueStyle: 'soundOnly', crowdNoise: 'off' }));
    renderApp();
    await startMode('Jaguar Claw');
    await advance(620);

    const target = screen.getByRole('button', { name: 'Swipe target' });
    expect(target.querySelector('svg path[d^="M16 4"]')).toBeNull();

    const calls = vi.mocked(playSoundCue).mock.calls.map(call => call[0]);
    const direction = calls[calls.length - 1];
    expect(['left', 'right', 'up', 'down']).toContain(direction);

    swipeTargetInDirection(target, direction as 'left' | 'right' | 'up' | 'down');
    await advance(260);
    expect(screen.getByLabelText('Current streak 1')).toBeInTheDocument();
  });

  it('on-screen cues stay as they were when sound cues are off', async () => {
    renderApp();
    await startMode('Jaguar Claw');
    await advance(620);

    expect(screen.getByRole('button', { name: /swipe target (left|right|up|down)/i })).toBeInTheDocument();
    expect(playSoundCue).not.toHaveBeenCalled();
  });

  it('plays a go call with each Quick Tap target when sound is added', async () => {
    localStorage.setItem(SOUND_KEY, JSON.stringify({ cueStyle: 'soundAndVisual', crowdNoise: 'off' }));
    renderApp();
    await startMode('Cobra Strike');
    await advance(900);

    expect(screen.getAllByRole('button', { name: 'Hit target' }).length).toBeGreaterThan(0);
    expect(playSoundCue).toHaveBeenCalledWith('go');
  });

  it('runs crowd noise during the round and stops it on pause', async () => {
    localStorage.setItem(SOUND_KEY, JSON.stringify({ cueStyle: 'visual', crowdNoise: 'loud' }));
    renderApp();
    await startMode('Cobra Strike');
    expect(startCrowdNoise).toHaveBeenCalledWith('loud');

    vi.mocked(stopCrowdNoise).mockClear();
    fireEvent.click(screen.getByRole('button', { name: /pause game/i }));
    await flushMicrotasks();
    expect(stopCrowdNoise).toHaveBeenCalled();
  });
});
