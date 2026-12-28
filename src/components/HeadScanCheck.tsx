import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { TrialCameraFrame } from './BodyReactionTrials';
import { isNeutralBody } from '../input/bodyReactionTrials';
import {
  HEAD_SCAN_CUE_LEVELS,
  HEAD_SCAN_DISCLAIMER,
  HEAD_SCAN_LABEL,
  HEAD_SCAN_PRIVACY,
  buildHeadScanRounds,
  createHeadScanSession,
  headScanOutcomeLabel,
  summarizeHeadScan,
  type HeadScanFrame,
  type HeadScanOptions,
  type HeadScanRoundResult,
  type HeadScanSnapshot,
} from '../input/headScanCheck';
import { isMovementDiagnosticsAllowed, setDiagnosticsReportExtra } from './MovementDiagnosticsPanel';
import { createHeadDiagnosticsLog } from '../input/headScanDiagnostics';
import { playSoundCue } from '../utils/soundCues';

interface HeadScanCheckProps {
  options: HeadScanOptions;
  subscribeFrames: (listener: (frame: TrialCameraFrame) => void) => () => void;
  readMediaTimeS: () => number | null;
  /** Retake the movement engine's still reading too. */
  onRecalibrate: () => void;
  onExit: () => void;
  /** Called once when every round has an outcome; the camera turns off and the summary shows. */
  onFinished: (results: readonly HeadScanRoundResult[]) => void;
}

/** One camera-loop frame in the shape the head session takes. Points are passed on and not kept. */
export const toHeadScanFrame = (frame: TrialCameraFrame): HeadScanFrame =>
  frame.state
    ? {
        nowMs: frame.nowMs,
        mediaTimeS: frame.mediaTimeS,
        landmarks: frame.landmarks ?? null,
        body: {
          ready: frame.state.status === 'ready',
          still: isNeutralBody(frame.state),
          trackingQuality: frame.state.trackingQuality,
        },
      }
    : { nowMs: frame.nowMs, mediaTimeS: null, landmarks: undefined, body: null };

const fmt = (value: number | null | undefined, digits = 2) =>
  value == null || !Number.isFinite(value) ? '-' : value.toFixed(digits);

/**
 * Scan Check by head turn: after a random wait a cue shows on the left or right
 * (and, if chosen, a tone from that side); the athlete turns their head toward
 * it, then faces the phone again for the next one. Pause and Exit are always on
 * screen. Scoring stops whenever the head points are not clearly in view.
 */
export const HeadScanCheck = ({
  options,
  subscribeFrames,
  readMediaTimeS,
  onRecalibrate,
  onExit,
  onFinished,
}: HeadScanCheckProps) => {
  const { theme } = useTheme();
  const showsPicture = options.cueStyle !== 'soundOnly';
  const playsSound = options.cueStyle !== 'visual';
  const rounds = useMemo(() => buildHeadScanRounds(options), [options]);
  const session = useMemo(
    () => createHeadScanSession({ rounds, sensitivity: options.sensitivity }),
    [options.sensitivity, rounds],
  );
  const [snap, setSnap] = useState<HeadScanSnapshot>(() => session.start());
  const [diagnostics] = useState(() => isMovementDiagnosticsAllowed());
  const [headView, setHeadView] = useState<HeadScanSnapshot['head'] | null>(null);
  const presentingRef = useRef(false);
  const finishedRef = useRef(false);
  const headLog = useMemo(() => createHeadDiagnosticsLog(), []);

  useEffect(() => {
    if (!diagnostics) return undefined;
    return setDiagnosticsReportExtra(() => headLog.lines(options.sensitivity));
  }, [diagnostics, headLog, options.sensitivity]);

  const update = useCallback((next: HeadScanSnapshot) => {
    setSnap(previous =>
      previous.phase === next.phase && previous.roundIndex === next.roundIndex && previous.last === next.last
        ? previous
        : next,
    );
  }, []);

  useEffect(
    () =>
      subscribeFrames(frame => {
        const next = session.frame(toHeadScanFrame(frame));
        update(next);
        if (diagnostics && frame.state) {
          setHeadView(next.head);
          headLog.add(next.head, next.phase);
        }
      }),
    [diagnostics, headLog, session, subscribeFrames, update],
  );

  // The cue time is the animation frame that first draws it (and starts its tone).
  useLayoutEffect(() => {
    if (snap.phase !== 'cue' || presentingRef.current) return undefined;
    presentingRef.current = true;
    const cue = snap.cue;
    const id = requestAnimationFrame(ts => {
      if (playsSound && cue) playSoundCue(cue);
      update(session.present({ atMs: ts, mediaTimeS: readMediaTimeS() }));
      presentingRef.current = false;
    });
    return () => {
      cancelAnimationFrame(id);
      presentingRef.current = false;
    };
  }, [playsSound, readMediaTimeS, session, snap.cue, snap.phase, update]);

  useEffect(() => {
    if (snap.phase !== 'done' || finishedRef.current) return;
    finishedRef.current = true;
    onFinished(snap.results);
  }, [onFinished, snap.phase, snap.results]);

  const pause = () => update(session.pause());
  const resume = () => {
    onRecalibrate();
    update(session.resume());
  };
  const retake = () => {
    onRecalibrate();
    update(session.recalibrate());
  };

  const practiceCount = rounds.filter(round => round.practice).length;
  const inPractice = snap.plan?.practice ?? false;
  const countedIndex = snap.roundIndex - practiceCount;
  const roundLabel = inPractice
    ? `Practice ${snap.roundIndex + 1} / ${practiceCount}`
    : `Round ${Math.min(countedIndex + 1, rounds.length - practiceCount)} / ${rounds.length - practiceCount}`;

  const cueUp = snap.phase === 'cue' || snap.phase === 'go';
  let big = '';
  let small = '';
  switch (snap.phase) {
    case 'calibrating':
      big = 'Face the phone';
      small = 'Taking a still reading. Look straight at the phone with your shoulders square and your head and shoulders in view.';
      break;
    case 'center':
      big = 'Face the phone';
      small = 'Look back at the phone and keep your shoulders still to start the next cue.';
      break;
    case 'wait':
      big = 'Wait';
      small = 'Keep facing the phone. The cue comes after a random wait.';
      break;
    case 'cue':
    case 'go':
      big = '';
      small = showsPicture ? 'Turn your head toward the arrow' : 'Turn your head toward the sound';
      break;
    case 'result':
      big = snap.last ? headScanOutcomeLabel(snap.last) : '';
      small = snap.last?.practice ? 'Practice round, not counted.' : 'Face the phone again for the next cue.';
      break;
    case 'paused':
      big = 'Paused';
      small = 'Scoring is stopped. Resume takes a new still reading first.';
      break;
    default:
      big = 'Done';
      small = '';
  }

  const level = HEAD_SCAN_CUE_LEVELS[snap.plan?.level ?? 0];
  const border = { border: `1px solid ${theme.textColor}66` };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col items-center justify-center px-4 text-center"
      style={{ color: theme.textColor, backgroundColor: theme.backgroundColor }}
      data-testid="head-scan-check"
    >
      <p className="text-sm uppercase tracking-[0.18em] opacity-75" aria-live="polite">
        {roundLabel} · Scan Check (experimental)
      </p>

      {cueUp && showsPicture && snap.cue && (
        <div
          className="fixed top-1/2 -translate-y-1/2 font-black leading-none"
          style={{
            [snap.cue === 'left' ? 'left' : 'right']: `${level.edge * 100}%`,
            fontSize: `clamp(${4 * level.scale}rem, ${26 * level.scale}vw, ${14 * level.scale}rem)`,
            color: theme.targetColor,
          }}
          data-testid="head-scan-cue"
          aria-label={snap.cue === 'left' ? 'Cue on the left' : 'Cue on the right'}
        >
          {snap.cue === 'left' ? '←' : '→'}
        </div>
      )}

      <p
        className="font-display mt-4 font-black leading-tight"
        style={{ fontSize: 'clamp(2.25rem, 10vw, 5rem)' }}
        data-testid="head-scan-big"
      >
        {big}
      </p>
      <p className="mt-3 max-w-md text-lg" data-testid="head-scan-small">
        {small}
      </p>

      <ol className="mt-6 flex max-w-md flex-wrap justify-center gap-2 text-xs" aria-label="Rounds so far">
        {snap.results.map((row, index) => (
          <li key={index} className="rounded-full px-2 py-1" style={{ ...border, opacity: row.practice ? 0.6 : 1 }}>
            {row.practice ? 'P' : index + 1 - practiceCount}. {row.cue === 'left' ? '←' : '→'} {headScanOutcomeLabel(row)}
          </li>
        ))}
      </ol>

      <p className="mt-6 max-w-sm text-xs opacity-70">{HEAD_SCAN_DISCLAIMER}</p>

      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {snap.phase === 'paused' ? (
          <button type="button" onClick={resume} className="rounded-xl px-3 py-2 text-sm" style={border}>
            Resume
          </button>
        ) : (
          snap.phase !== 'done' && (
            <button type="button" onClick={pause} className="rounded-xl px-3 py-2 text-sm" style={border}>
              Pause
            </button>
          )
        )}
        {(snap.phase === 'center' || snap.phase === 'wait' || snap.phase === 'calibrating') && (
          <button type="button" onClick={retake} className="rounded-xl px-3 py-2 text-sm" style={border}>
            Take the still reading again
          </button>
        )}
        <button type="button" onClick={onExit} className="rounded-xl px-3 py-2 text-sm" style={border}>
          Exit
        </button>
      </div>

      {diagnostics && headView && (
        <dl
          className="fixed left-3 top-3 z-50 grid grid-cols-2 gap-x-3 rounded-xl px-3 py-2 text-left text-[11px]"
          style={{ backgroundColor: 'rgba(2, 8, 12, 0.86)', ...border }}
          data-testid="head-scan-diagnostics"
          aria-label="Head reading (preview only)"
        >
          <dt>Class</dt>
          <dd>{headView.classification}</dd>
          <dt>Turn</dt>
          <dd>{fmt(headView.measures?.yaw)}</dd>
          <dt>Shoulders</dt>
          <dd>{fmt(headView.measures?.torsoTurn)}</dd>
          <dt>Shift</dt>
          <dd>{fmt(headView.measures?.shift)}</dd>
          <dt>Distance</dt>
          <dd>{fmt(headView.measures?.scaleChange)}</dd>
          <dt>Confidence</dt>
          <dd>{fmt(headView.confidence)}</dd>
          <dt>Points</dt>
          <dd>{headView.source ?? '-'}</dd>
          <dt>Tracking</dt>
          <dd>{headView.trackingQuality}</dd>
        </dl>
      )}
    </div>
  );
};

/** The round's summary, shown once and not saved anywhere. */
export const HeadScanSummaryCard = ({
  results,
  onPlayAgain,
  onMainMenu,
}: {
  results: readonly HeadScanRoundResult[];
  onPlayAgain: () => void;
  onMainMenu: () => void;
}) => {
  const { theme } = useTheme();
  const summary = summarizeHeadScan(results);
  const ms = (value: number | null) => (value == null ? 'needs 3 correct' : `${value} ms`);
  const rows: Array<[string, string]> = [
    ['Correct responses', `${summary.correct} of ${summary.rounds}`],
    ['Direction errors', String(summary.directionErrors)],
    ['Median response time', ms(summary.medianMs)],
    ['Left cues', `${summary.left.correct} of ${summary.left.cued} correct · median ${ms(summary.left.medianMs)}`],
    ['Right cues', `${summary.right.correct} of ${summary.right.cued} correct · median ${ms(summary.right.medianMs)}`],
    ['Turned left / right', `${summary.turnedLeft} / ${summary.turnedRight}`],
    ['False starts', String(summary.falseStarts)],
    ['Missed cues', String(summary.missed)],
    ['Tracking interruptions', String(summary.trackingInterruptions)],
    ['Unclear turns', String(summary.unclear)],
    ['Shoulders turned', String(summary.torsoRotations)],
    ['Body moved', String(summary.bodyMoves)],
  ];
  const border = { border: `1px solid ${theme.textColor}2d` };
  return (
    <div
      className="mx-auto mt-6 w-full max-w-sm rounded-2xl p-4"
      style={{ color: theme.textColor, backgroundColor: 'rgba(2, 8, 12, 0.86)', ...border }}
      data-testid="head-scan-summary"
    >
      <h2 className="text-lg font-bold">Scan Check summary</h2>
      <p className="mt-1 text-xs opacity-75">{HEAD_SCAN_LABEL} (experimental). Practice rounds are not counted.</p>
      <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="opacity-75">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs opacity-70">{HEAD_SCAN_DISCLAIMER}</p>
      <p className="mt-2 text-xs opacity-70">{HEAD_SCAN_PRIVACY} This summary is not saved.</p>
      <button
        type="button"
        onClick={onPlayAgain}
        className="mt-4 w-full rounded-xl px-3 py-2 text-sm"
        style={{ backgroundColor: `${theme.targetColor}22`, border: `1px solid ${theme.targetColor}bb` }}
      >
        Play again
      </button>
      <button type="button" onClick={onMainMenu} className="mt-2 w-full rounded-xl px-3 py-2 text-sm" style={border}>
        Back to menu
      </button>
    </div>
  );
};
