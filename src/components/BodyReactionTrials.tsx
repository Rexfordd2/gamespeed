import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { Game } from './Game';
import type { MovementEngineState, MovementEventV2 } from '../input/movementEngine';
import type { PoseLandmarkLike } from '../input/bodyInput';
import { createReactionSession, type ReactionSessionSnapshot } from '../input/reactionSession';
import type { TrialDirection, TrialKind, TrialOutcome } from '../input/reactionTrial';
import {
  BODY_TRIAL_DISCLAIMER,
  BODY_TRIAL_HOLD_MS,
  BODY_TRIAL_RULES,
  bodyTrialPlaysSound,
  bodyTrialShowsPicture,
  buildBodyTrialResult,
  buildBodyTrialRounds,
  resolveBodyTrialCueStyle,
  toSessionFrame,
} from '../input/bodyReactionTrials';
import { getAnimalInstinct } from '../config/animalInstincts';
import { playSoundCue } from '../utils/soundCues';

/** One animation frame from the camera loop. state is null when no tracker read ran on this frame. */
export type TrialCameraFrame = {
  nowMs: number;
  mediaTimeS: number | null;
  state: MovementEngineState | null;
  event: MovementEventV2 | null;
  /**
   * The pose points of this read, for Scan Check's head reading. Passed on in
   * memory for this frame only; never stored or sent.
   */
  landmarks?: readonly PoseLandmarkLike[] | null;
};

type GameComponentProps = Parameters<typeof Game>[0];

interface BodyReactionTrialsProps {
  kind: TrialKind;
  gameProps: Omit<GameComponentProps, 'inputMethod' | 'bodyGestureSource' | 'bodyPaused'>;
  subscribeFrames: (listener: (frame: TrialCameraFrame) => void) => () => void;
  /** video.currentTime now, for the cue's presentation frame. */
  readMediaTimeS: () => number | null;
  onRecalibrate: () => void;
  onExit: () => void;
  /** Called once, just before the result is handed on, so the camera can turn off. */
  onFinished: () => void;
}

const CUE_TEXT: Record<TrialDirection, string> = {
  left: '← LEFT',
  right: 'RIGHT →',
  up: '↑ JUMP',
  down: '↓ SQUAT',
};

export const bodyTrialOutcomeLabel = (outcome: TrialOutcome): string => {
  switch (outcome.status) {
    case 'valid':
      return `${outcome.responseMs} ms`;
    case 'false_start':
      return outcome.reason === 'moving_at_cue' ? 'Too early: already moving' : 'Too early: moved before the cue';
    case 'early':
      return 'Too early: faster than a real response';
    case 'wrong_direction':
      return 'Wrong way';
    case 'missed':
      return 'Missed';
    case 'low_confidence':
      return 'Unclear move';
    case 'tracking_lost':
      return 'Lost you';
    case 'frame_gap':
      return 'Camera paused';
    case 'interrupted':
      return 'Stopped';
  }
};

const IDLE_FRAME = (nowMs: number) => ({
  nowMs,
  mediaTimeS: null,
  detected: false,
  ready: false,
  neutral: false,
  trackingQuality: 'lost' as const,
  event: null,
});

/**
 * The Body Reaction Benchmark trial screen: random waits, a large cue readable
 * from 2 to 3 metres, optional sound on the same frame, and the shared timing
 * judge. Each round's outcome shows as it happens; at the end the result goes to
 * the usual end screen as a body round.
 */
export const BodyReactionTrials = ({
  kind,
  gameProps,
  subscribeFrames,
  readMediaTimeS,
  onRecalibrate,
  onExit,
  onFinished,
}: BodyReactionTrialsProps) => {
  const { theme } = useTheme();
  const cueStyle = resolveBodyTrialCueStyle(gameProps.soundTraining?.cueStyle);
  const showsPicture = bodyTrialShowsPicture(cueStyle);
  const playsSound = bodyTrialPlaysSound(cueStyle);
  const rounds = useMemo(() => buildBodyTrialRounds(kind), [kind]);
  const session = useMemo(
    () => createReactionSession({ kind, rounds, rules: BODY_TRIAL_RULES, holdMs: BODY_TRIAL_HOLD_MS }),
    [kind, rounds],
  );
  const [snap, setSnap] = useState<ReactionSessionSnapshot>(() => session.start());
  const presentingRef = useRef(false);
  const finishedRef = useRef(false);

  const update = useCallback((next: ReactionSessionSnapshot) => {
    setSnap(previous =>
      previous.phase === next.phase &&
      previous.roundIndex === next.roundIndex &&
      previous.lastOutcome === next.lastOutcome
        ? previous
        : next,
    );
  }, []);

  useEffect(
    () =>
      subscribeFrames(frame => {
        const next = frame.state
          ? session.frame(toSessionFrame({ nowMs: frame.nowMs, mediaTimeS: frame.mediaTimeS, state: frame.state, event: frame.event }))
          : session.frame(IDLE_FRAME(frame.nowMs));
        update(next);
      }),
    [session, subscribeFrames, update],
  );

  // The cue time is the animation frame that first draws it (and starts its sound).
  useLayoutEffect(() => {
    if (snap.phase !== 'cue' || presentingRef.current) return undefined;
    presentingRef.current = true;
    const cue = snap.cue;
    const id = requestAnimationFrame(ts => {
      if (playsSound && cue) playSoundCue(kind === 'simple' ? 'go' : cue);
      update(session.present({ atMs: ts, mediaTimeS: readMediaTimeS() }));
      presentingRef.current = false;
    });
    return () => {
      cancelAnimationFrame(id);
      presentingRef.current = false;
    };
  }, [kind, playsSound, readMediaTimeS, session, snap.cue, snap.phase, update]);

  useEffect(() => {
    if (snap.phase !== 'done' || finishedRef.current) return;
    finishedRef.current = true;
    onFinished();
    gameProps.onGameOver(
      buildBodyTrialResult({
        kind,
        cueStyle,
        outcomes: snap.outcomes,
        modeName: getAnimalInstinct('reactionBenchmark').experienceName,
        sport: gameProps.selectedSport,
      }),
    );
  }, [cueStyle, gameProps, kind, onFinished, snap.outcomes, snap.phase]);

  const retakeStillReading = () => {
    onRecalibrate();
    update(session.recalibrate());
  };

  const cueUp = snap.phase === 'cue' || snap.phase === 'go';
  let big = '';
  let small = '';
  switch (snap.phase) {
    case 'calibrating':
      big = 'Hold still';
      small = 'Taking a still reading. Stand 2 to 3 metres back, shoulders and hips in view.';
      break;
    case 'center':
      big = 'Middle';
      small = 'Stand still in the middle to start the round.';
      break;
    case 'wait':
      big = 'Wait';
      small = 'Stay still. The cue comes after a random wait.';
      break;
    case 'cue':
    case 'go':
      big = showsPicture ? (kind === 'simple' ? 'GO' : snap.cue ? CUE_TEXT[snap.cue] : 'GO') : '';
      small = showsPicture ? 'Move now' : 'Listen and move now';
      break;
    case 'result':
      big = snap.lastOutcome ? bodyTrialOutcomeLabel(snap.lastOutcome) : '';
      small = 'Next round coming.';
      break;
    default:
      big = 'Done';
      small = 'Saving your result.';
  }

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col items-center justify-center px-4 text-center"
      style={{
        color: theme.textColor,
        backgroundColor: cueUp && showsPicture ? theme.targetColor : theme.backgroundColor,
      }}
      data-testid="body-reaction-trials"
    >
      <p className="text-sm uppercase tracking-[0.18em] opacity-75" aria-live="polite">
        Round {Math.min(snap.roundIndex + 1, snap.roundCount)} / {snap.roundCount} · {kind === 'simple' ? 'Simple' : 'Choice'}
      </p>
      <p
        className="font-display mt-4 font-black leading-none"
        style={{ fontSize: 'clamp(4rem, 22vw, 12rem)', color: cueUp && showsPicture ? theme.backgroundColor : theme.textColor }}
        data-testid="body-trial-big"
      >
        {big}
      </p>
      <p className="mt-4 text-lg" data-testid="body-trial-small">
        {small}
      </p>
      <ol className="mt-6 flex max-w-md flex-wrap justify-center gap-2 text-xs" aria-label="Rounds so far">
        {snap.outcomes.map((outcome, index) => (
          <li key={index} className="rounded-full px-2 py-1" style={{ border: `1px solid ${theme.textColor}44` }}>
            {index + 1}. {bodyTrialOutcomeLabel(outcome)}
          </li>
        ))}
      </ol>
      <p className="mt-6 max-w-sm text-xs opacity-70">{BODY_TRIAL_DISCLAIMER}</p>
      <div className="mt-4 flex gap-2">
        {(snap.phase === 'center' || snap.phase === 'wait' || snap.phase === 'calibrating') && (
          <button
            type="button"
            onClick={retakeStillReading}
            className="rounded-xl px-3 py-2 text-sm"
            style={{ border: `1px solid ${theme.textColor}66` }}
          >
            Take the still reading again
          </button>
        )}
        <button type="button" onClick={onExit} className="rounded-xl px-3 py-2 text-sm" style={{ border: `1px solid ${theme.textColor}66` }}>
          Exit
        </button>
      </div>
    </div>
  );
};
