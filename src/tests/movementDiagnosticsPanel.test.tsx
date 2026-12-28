import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MovementDiagnosticsPanel,
  clearDiagnosticsReportExtra,
  setDiagnosticsReportExtra,
} from '../components/MovementDiagnosticsPanel';
import type { MovementDiagnosticsSnapshot } from '../input/movementDiagnostics';

const snapshot: MovementDiagnosticsSnapshot = {
  cameraFps: 29,
  inferenceFps: 27,
  inferenceMeanMs: 11,
  inferenceP95Ms: 19,
  skippedFrames: { stale: 0, hidden: 0, notReady: 1, error: 0 },
  activeTrackingLoops: 1,
  activeCameraTracks: 1,
  calibrationFailures: 0,
  meanTrackingConfidence: 0.82,
  processingLatencyMeanMs: 14,
  processingLatencyP95Ms: 22,
  duplicateEvents: 0,
  eventsEmitted: 3,
  outOfFrameMs: 0,
  detectIntervalMs: 33,
  latencyNote: '',
};

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('VITE_VERCEL_ENV', 'preview');
  window.history.replaceState({}, '', '/?movementDiagnostics=1');
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  clearDiagnosticsReportExtra();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  window.history.replaceState({}, '', '/');
});

const play = (seconds: number) =>
  act(() => {
    vi.advanceTimersByTime(seconds * 1000);
  });

describe('movement diagnostics copy report', () => {
  it('copies a report with the feature, the session numbers and a screen\'s extra lines', async () => {
    const release = setDiagnosticsReportExtra(() => ['Head reading (Scan Check)']);
    render(<MovementDiagnosticsPanel read={() => snapshot} active feature="Swipe Strike" />);
    play(3);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
    });
    const text = writeText.mock.calls[0]![0];
    expect(text).toContain('Movement diagnostics report (GameSpeed)');
    expect(text).toContain('Feature: Swipe Strike');
    expect(text).toContain('Seconds with camera frames: 3');
    expect(text).toContain('Head reading (Scan Check)');
    expect(screen.getByRole('status').textContent).toContain('Report copied');
    release();
  });

  it('keeps a closed screen\'s last lines for the summary, and drops them on the next camera session', async () => {
    let n = 0;
    const release = setDiagnosticsReportExtra(() => [`Head lines ${++n}`]);
    const { rerender } = render(<MovementDiagnosticsPanel read={() => snapshot} active feature="Scan Check" />);
    play(1);
    release();
    rerender(<MovementDiagnosticsPanel read={() => snapshot} active={false} feature="Scan Check" />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
    });
    expect(writeText.mock.calls[0]![0]).toContain('Head lines 1');
    rerender(<MovementDiagnosticsPanel read={() => snapshot} active feature="Scan Check" />);
    play(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
    });
    expect(writeText.mock.calls[1]![0]).not.toContain('Head lines');
  });

  it('shows the text to select when copying is refused', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    render(<MovementDiagnosticsPanel read={() => snapshot} active />);
    play(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
    });
    expect(screen.getByRole('status').textContent).toContain('Select the text below');
    expect((screen.getByLabelText('Diagnostics report') as HTMLTextAreaElement).value).toContain('Feature: Body control');
  });

  it('stays hidden outside preview builds even with the address flag', () => {
    vi.stubEnv('VITE_VERCEL_ENV', 'production');
    vi.stubEnv('DEV', false);
    render(<MovementDiagnosticsPanel read={() => snapshot} active />);
    expect(screen.queryByRole('button', { name: 'Copy report' })).toBeNull();
  });
});
