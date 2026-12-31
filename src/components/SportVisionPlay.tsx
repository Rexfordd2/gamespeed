import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SportType } from '../config/sports';
import { useTheme } from '../context/ThemeContext';
import type { TrialCameraFrame } from './BodyReactionTrials';
import { MARKER_FILL, MARKER_LABEL } from '../vision/ballArt';
import type { Viewport } from '../vision/flight';
import { renderVisionFrame } from '../vision/render';
import { createVisionSession, type VisionSessionSnapshot } from '../vision/session';
import type { TrialOutcome, VisionInput, VisionTrial } from '../vision/types';

interface SportVisionPlayProps {
  trials: readonly VisionTrial[];
  input: VisionInput;
  sport: SportType;
  onFinished: (outcomes: readonly TrialOutcome[]) => void;
  onExit: () => void;
  /** Camera play: one call per animation frame from the camera session. */
  subscribeFrames?: (listener: (frame: TrialCameraFrame) => void) => () => void;
  onRecalibrate?: () => void;
}

/** The player can be out of view this long before the ball waits. */
const OUT_OF_VIEW_PAUSE_MS = 300;
const FALLBACK_VIEWPORT: Viewport = { width: 390, height: 700 };

export const outcomeText = (outcome: TrialOutcome): string => {
  const ms = (value: number) => `${Math.abs(value)} ms ${value < 0 ? 'early' : 'late'}`;
  switch (outcome.status) {
    case 'perfect':
      if (outcome.spatialErrorCm !== undefined) return `Perfect read: ${outcome.spatialErrorCm} cm off`;
      if (outcome.found !== undefined) return `All ${outcome.of} found`;
      return outcome.timingErrorMs !== undefined ? `Perfect: ${ms(outcome.timingErrorMs)}` : 'Perfect';
    case 'good':
      if (outcome.spatialErrorCm !== undefined) return `Close: ${outcome.spatialErrorCm} cm off`;
      if (outcome.found !== undefined) return `${outcome.found} of ${outcome.of} found`;
      return outcome.timingErrorMs !== undefined ? `Good: ${ms(outcome.timingErrorMs)}` : 'Good';
    case 'early':
      return outcome.timingErrorMs !== undefined ? `Early: ${ms(outcome.timingErrorMs)}` : 'Early';
    case 'late':
      return outcome.timingErrorMs !== undefined ? `Late: ${ms(outcome.timingErrorMs)}` : 'Late';
    case 'offTarget':
      return outcome.spatialErrorCm !== undefined ? `Off: ${outcome.spatialErrorCm} cm away` : 'Not on the ball';
    case 'correct':
      return outcome.leadMs !== undefined && outcome.leadMs > 0 ? `Right: called ${outcome.leadMs} ms before it got there` : 'Right';
    case 'wrong':
      if (outcome.found !== undefined) return `None found`;
      return 'Wrong one';
    case 'correctLeave':
      return 'Good leave';
    case 'chased':
      return 'Chased it: that one was a leave';
    case 'missed':
      return 'Missed';
    case 'falseStart':
      return 'Too early';
    case 'void':
      return 'Not counted';
  }
};

const goodStatus = (outcome: TrialOutcome) =>
  outcome.status === 'perfect' || outcome.status === 'good' || outcome.status === 'correct' || outcome.status === 'correctLeave';

/**
 * Plays one Sport Vision set. The ball is drawn on a canvas from the judge's
 * clock each animation frame; taps and camera moves go to the judge with the
 * time they happened. Camera frames are used in memory and never kept.
 */
export const SportVisionPlay = ({
  trials,
  input,
  sport,
  onFinished,
  onExit,
  subscribeFrames,
  onRecalibrate,
}: SportVisionPlayProps) => {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<Viewport>(FALLBACK_VIEWPORT);
  const session = useMemo(() => createVisionSession(trials, input, FALLBACK_VIEWPORT), [trials, input]);
  const [view, setView] = useState<VisionSessionSnapshot>(() => session.snapshot());
  const [paused, setPaused] = useState(false);
  const [outOfView, setOutOfView] = useState(false);
  const viewKeyRef = useRef('');
  const finishedRef = useRef(false);
  const outOfViewSinceRef = useRef<number | null>(null);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const reduceMotion = useMemo(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const publish = useCallback((snapshot: VisionSessionSnapshot) => {
    const key = `${snapshot.phase}|${snapshot.trialIndex}|${snapshot.outcomes.length}|${snapshot.picks.join(',')}`;
    if (key !== viewKeyRef.current) {
      viewKeyRef.current = key;
      setView(snapshot);
    }
    if (snapshot.phase === 'done' && !finishedRef.current) {
      finishedRef.current = true;
      onFinishedRef.current([...snapshot.outcomes]);
    }
  }, []);

  // Size the canvas to its box, sharp on high-density screens.
  useLayoutEffect(() => {
    const resize = () => {
      const box = containerRef.current?.getBoundingClientRect();
      const width = box && box.width > 0 ? box.width : typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : FALLBACK_VIEWPORT.width;
      const height = box && box.height > 0 ? box.height : typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : FALLBACK_VIEWPORT.height;
      viewportRef.current = { width, height };
      session.setViewport(viewportRef.current);
      const canvas = canvasRef.current;
      if (canvas) {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        let ctx: CanvasRenderingContext2D | null = null;
        try {
          ctx = canvas.getContext('2d');
        } catch {
          ctx = null;
        }
        ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [session]);

  // The judge's clock runs on every animation frame.
  useEffect(() => {
    session.start(performance.now());
    finishedRef.current = false;
    let raf = 0;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvasRef.current?.getContext('2d') ?? null;
    } catch {
      ctx = null;
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const snapshot = session.tick(now);
      renderVisionFrame(ctx, snapshot, now, viewportRef.current, { sport, input, reduceMotion });
      publish(snapshot);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [input, publish, reduceMotion, session, sport]);

  // Camera play: moves come from the movement engine; the ball waits while the player is out of view.
  useEffect(() => {
    if (!subscribeFrames) return undefined;
    return subscribeFrames(frame => {
      const state = frame.state;
      if (state) {
        if (state.status !== 'ready') {
          outOfViewSinceRef.current ??= frame.nowMs;
          if (frame.nowMs - outOfViewSinceRef.current > OUT_OF_VIEW_PAUSE_MS) {
            const snapshot = session.pause(frame.nowMs);
            setOutOfView(true);
            publish(snapshot);
          }
          return;
        }
        outOfViewSinceRef.current = null;
        if (session.snapshot().phase === 'paused') {
          setOutOfView(false);
          publish(session.resume(frame.nowMs));
        }
      }
      if (frame.event) publish(session.move(frame.event.direction, frame.event.startedAtMs, frame.nowMs));
    });
  }, [publish, session, subscribeFrames]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (input !== 'touch' || paused) return;
    const box = containerRef.current?.getBoundingClientRect();
    const point = { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
    publish(session.tap(point, performance.now()));
  };

  const togglePause = () => {
    const now = performance.now();
    if (paused) {
      setPaused(false);
      publish(session.resume(now));
    } else {
      setPaused(true);
      publish(session.pause(now));
    }
  };

  const trial = view.trial;
  const showFeedback = view.phase === 'feedback' && view.lastOutcome;
  const panelStyle = {
    color: theme.textColor,
    backgroundColor: 'rgba(2, 8, 12, 0.72)',
    border: `1px solid ${theme.textColor}2d`,
  };
  const buttonStyle = {
    color: theme.textColor,
    backgroundColor: `${theme.targetColor}22`,
    border: `1px solid ${theme.targetColor}bb`,
  };

  const hint = (() => {
    if (!trial) return '';
    if (view.phase === 'waiting') return 'Get ready…';
    if (view.phase === 'highlight') return 'Remember the glowing balls.';
    if (view.phase === 'tracking') return 'Keep your eyes on them.';
    if (view.phase === 'select' && trial.response.kind === 'track')
      return `Tap the ${trial.response.targets.length} balls you followed.`;
    if (view.phase === 'answer') return 'Which colour did you see?';
    return '';
  })();

  return (
    <div className="fixed inset-0 z-40 select-none" style={{ backgroundColor: '#020617', touchAction: 'none' }} data-testid="sport-vision-play">
      <div ref={containerRef} className="absolute inset-0" onPointerDown={onPointerDown} data-testid="sport-vision-field">
        <canvas ref={canvasRef} className="block h-full w-full" aria-label="Ball flight" role="img" />
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 p-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <div className="mx-auto max-w-md rounded-xl px-3 py-2 text-center" style={panelStyle}>
          <p className="text-[10px] uppercase tracking-[0.16em] opacity-70">
            {trial ? `${trial.scenario} · ${Math.min(view.trialIndex + 1, view.total)} of ${view.total}` : 'Done'}
          </p>
          {trial && <p className="mt-1 text-sm" data-testid="sport-vision-instruction">{trial.instruction}</p>}
        </div>
      </div>

      {hint && !showFeedback && (
        <p className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-lg font-semibold" style={{ color: theme.textColor }} aria-live="polite">
          {hint}
        </p>
      )}

      {showFeedback && view.lastOutcome && (
        <p
          className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-xl font-bold"
          style={{ color: goodStatus(view.lastOutcome) ? '#4ade80' : '#fca5a5' }}
          role="status"
          data-testid="sport-vision-feedback"
        >
          {outcomeText(view.lastOutcome)}
        </p>
      )}

      {view.phase === 'answer' && trial?.response.kind === 'color' && (
        <div className="absolute inset-x-0 bottom-24 mx-auto grid max-w-md grid-cols-2 gap-2 px-4" role="group" aria-label="Colour you saw">
          {trial.response.options.map(color => (
            <button
              key={color}
              type="button"
              onClick={() => publish(session.chooseColor(color, performance.now()))}
              className="min-h-14 rounded-xl text-base font-semibold"
              style={{ backgroundColor: MARKER_FILL[color], color: color === 'yellow' ? '#111827' : '#ffffff' }}
            >
              {MARKER_LABEL[color]}
            </button>
          ))}
        </div>
      )}

      {(paused || outOfView) && (
        <div className="absolute inset-x-0 top-[45%] mx-auto max-w-xs rounded-xl px-4 py-3 text-center text-sm" style={panelStyle} role="alert">
          {outOfView ? 'Step back into view. The ball waits for you.' : 'Paused. That ball will be played again.'}
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex justify-center gap-2 p-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        {input === 'touch' && (
          <button type="button" onClick={togglePause} className="min-h-11 rounded-xl px-4 text-sm" style={buttonStyle}>
            {paused ? 'Resume' : 'Pause'}
          </button>
        )}
        {input === 'body' && onRecalibrate && (
          <button type="button" onClick={onRecalibrate} className="min-h-11 rounded-xl px-4 text-sm" style={buttonStyle}>
            Still reading again
          </button>
        )}
        <button type="button" onClick={onExit} className="min-h-11 rounded-xl px-4 text-sm" style={{ ...buttonStyle, backgroundColor: 'transparent' }}>
          Exit
        </button>
      </div>
    </div>
  );
};
