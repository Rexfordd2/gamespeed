import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTheme } from '../context/ThemeContext';
import type { BodyControlSettings } from '../types/game';
import { Game, type BodyGestureSource } from './Game';
import { BodyGesture, LiveMovementStatus, gestureFromKey } from '../input/bodyInput';
import { disposePoseLandmarker, getPoseLandmarker, nextVideoTimestampMs } from '../input/poseLandmarker';
import { selectPrimaryPose } from '../input/movementContract';
import { createMovementEngine } from '../input/movementEngine';
import {
  claimCamera,
  createAdaptiveDetectInterval,
  createMovementDiagnostics,
  registerCameraTracks,
  registerTrackingLoop,
} from '../input/movementDiagnostics';
import { MovementDiagnosticsPanel } from './MovementDiagnosticsPanel';
import { BODY_MODE_HOW_TO, BODY_MODE_NAMES, isBodyMode } from '../input/bodyModes';
import type { TrialKind } from '../input/reactionTrial';
import { BODY_TRIAL_KIND_NAMES } from '../input/bodyReactionTrials';
import { BodyReactionTrials, type TrialCameraFrame } from './BodyReactionTrials';
import { HeadScanCheck, HeadScanSummaryCard } from './HeadScanCheck';
import { DEFAULT_HEAD_SCAN_OPTIONS, HEAD_SCAN_PRIVACY, type HeadScanOptions, type HeadScanRoundResult } from '../input/headScanCheck';
import type { HeadSensitivity } from '../input/headOrientation';
import type { CueStyle } from '../types/game';

type GameComponentProps = Parameters<typeof Game>[0];

/** What a camera screen other than the built-in ones gets from the session. */
export interface CameraScreenApi {
  subscribeFrames: (listener: (frame: TrialCameraFrame) => void) => () => void;
  readMediaTimeS: () => number | null;
  onRecalibrate: () => void;
  onExit: () => void;
  /** The set is over: the camera turns off and the screen stays to show its result. */
  onFinished: () => void;
  /** Show the camera picture large (a move check before play) or small in the corner. */
  setLargePreview?: (large: boolean) => void;
}

/** A camera screen that gets every frame and runs its own start, like the trials (Sport Vision). */
export interface CustomCameraScreen {
  name: string;
  /** Setup lines shown before the camera turns on. */
  intro: readonly string[];
  render: (api: CameraScreenApi) => ReactNode;
}

interface BodySwipeSessionProps {
  gameProps: Omit<GameComponentProps, 'inputMethod' | 'bodyGestureSource' | 'bodyPaused'>;
  sensitivity: BodyControlSettings['sensitivity'];
  /** Reaction Benchmark only: play the camera-estimated simple or choice trials instead of the touch round. */
  reactionTrials?: boolean;
  /** Peripheral Pulse only: play the experimental Scan Check by head turn instead of the lean-and-jump Scan check. */
  headScan?: boolean;
  /** Plays this screen with the camera in place of the round (Sport Vision). */
  customScreen?: CustomCameraScreen;
}

type Phase = 'intro' | 'starting' | 'calibrating' | 'countdown' | 'playing' | 'summary' | 'stopped';

const HEAD_CUE_STYLES: Array<[CueStyle, string]> = [
  ['visual', 'Visual only'],
  ['soundAndVisual', 'Sound and visual'],
  ['soundOnly', 'Sound only'],
];
const HEAD_SENSITIVITIES: Array<[HeadSensitivity, string]> = [
  ['low', 'Bigger turn'],
  ['medium', 'Medium'],
  ['high', 'Smaller turn'],
];

const COUNTDOWN_SECONDS = 3;
/** How long the body can be out of view before the round waits for the player. */
const OUT_OF_VIEW_PAUSE_MS = 300;

const STATUS_TEXT: Record<LiveMovementStatus, string> = {
  no_body: 'Step into view, 2 to 3 metres from the phone.',
  partial_body: 'Step back until your shoulders and hips are in view.',
  calibrating: 'Stand still for a moment.',
  ready: 'Ready.',
};

const stopStream = (stream: MediaStream | null) => {
  stream?.getTracks().forEach(track => track.stop());
};

let ownerCounter = 0;

/**
 * Camera play for Swipe Strike, Reaction Benchmark and Scan check: camera
 * setup, a still reading, then the normal round with body moves in place of taps
 * and swipes.
 *
 * Nothing is recorded or uploaded. Each frame is read for shoulder and hip
 * points and dropped. The camera stops when the round ends, the player leaves,
 * or the screen is hidden.
 */
export const BodySwipeSession = ({
  gameProps,
  sensitivity,
  reactionTrials = false,
  headScan = false,
  customScreen,
}: BodySwipeSessionProps) => {
  const { theme } = useTheme();
  const bodyMode = gameProps.mode && isBodyMode(gameProps.mode) ? gameProps.mode : 'swipeStrike';
  const customMode = !!customScreen;
  const trialMode = !customMode && reactionTrials && bodyMode === 'reactionBenchmark';
  const headMode = !customMode && headScan && bodyMode === 'peripheralPulse';
  /** Both trial screens need every animation frame and skip the countdown. */
  const trialModeRef = useRef(trialMode || headMode || customMode);
  trialModeRef.current = trialMode || headMode || customMode;
  const [trialKind, setTrialKind] = useState<TrialKind>('simple');
  const [headOptions, setHeadOptions] = useState<HeadScanOptions>(() => ({
    ...DEFAULT_HEAD_SCAN_OPTIONS,
    cueStyle: gameProps.soundTraining?.cueStyle ?? DEFAULT_HEAD_SCAN_OPTIONS.cueStyle,
    sensitivity,
  }));
  const [headResults, setHeadResults] = useState<readonly HeadScanRoundResult[] | null>(null);
  const frameListenersRef = useRef(new Set<(frame: TrialCameraFrame) => void>());
  const modeName = customScreen ? customScreen.name : headMode ? 'Scan Check by head turn' : BODY_MODE_NAMES[bodyMode];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [customLargePreview, setCustomLargePreview] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastDetectAtRef = useRef(0);
  const lastMediaTimeRef = useRef(-1);
  const engineRef = useRef(createMovementEngine({ sensitivity }));
  const releasesRef = useRef<Array<() => void>>([]);
  const diagnosticsRef = useRef(createMovementDiagnostics());
  const paceRef = useRef(createAdaptiveDetectInterval());
  const stopForReasonRef = useRef<(reason: string) => void>(() => {});
  const listenersRef = useRef(new Set<(gesture: BodyGesture) => void>());
  const outOfViewSinceRef = useRef<number | null>(null);
  const phaseRef = useRef<Phase>('intro');
  const runIdRef = useRef(0);

  const [phase, setPhaseState] = useState<Phase>('intro');
  const [status, setStatus] = useState<LiveMovementStatus>('no_body');
  const [calibration, setCalibration] = useState(0);
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS);
  const [bodyPaused, setBodyPaused] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const gestureSource = useMemo<BodyGestureSource>(
    () => ({
      subscribe: listener => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
    }),
    [],
  );

  const emit = useCallback((gesture: BodyGesture) => {
    listenersRef.current.forEach(listener => listener(gesture));
  }, []);

  const subscribeFrames = useCallback((listener: (frame: TrialCameraFrame) => void) => {
    frameListenersRef.current.add(listener);
    return () => {
      frameListenersRef.current.delete(listener);
    };
  }, []);

  const emitFrame = useCallback((frame: TrialCameraFrame) => {
    frameListenersRef.current.forEach(listener => listener(frame));
  }, []);

  const readMediaTimeS = useCallback(() => {
    const video = videoRef.current;
    return video && video.readyState >= 2 ? video.currentTime : null;
  }, []);

  const shutdown = useCallback(() => {
    runIdRef.current += 1;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const releases = releasesRef.current;
    releasesRef.current = [];
    releases.forEach(release => release());
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stopForReason = useCallback(
    (reason: string) => {
      if (phaseRef.current === 'intro' || phaseRef.current === 'stopped') return;
      shutdown();
      setMessage(reason);
      setPhase('stopped');
    },
    [setPhase, shutdown],
  );

  // Camera off as soon as the screen is hidden or the page is left.
  useEffect(() => {
    stopForReasonRef.current = stopForReason;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        stopForReason('The camera turned off because you left the screen. That round was not saved.');
      }
    };
    const onPageHide = () => stopForReason('The camera turned off.');
    // Turning the phone changes what left and up look like to the camera.
    const onOrientation = () => engineRef.current.recalibrate('orientation');
    const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('orientationchange', onOrientation);
    orientation?.addEventListener?.('change', onOrientation);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('orientationchange', onOrientation);
      orientation?.removeEventListener?.('change', onOrientation);
    };
  }, [stopForReason]);

  useEffect(
    () => () => {
      shutdown();
      disposePoseLandmarker();
    },
    [shutdown],
  );

  useEffect(() => {
    engineRef.current.setSensitivity(sensitivity);
  }, [sensitivity]);

  // Arrow keys stand in for body moves when testing on a laptop in development.
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (phaseRef.current !== 'playing' || event.repeat) return;
      const gesture = gestureFromKey(event.key);
      if (gesture) {
        event.preventDefault();
        emit(gesture);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [emit]);

  // Countdown after the still reading, then the round starts.
  useEffect(() => {
    if (phase !== 'countdown') return undefined;
    if (countdown <= 0) {
      setPhase('playing');
      return undefined;
    }
    const id = window.setTimeout(() => setCountdown(value => value - 1), 1000);
    return () => window.clearTimeout(id);
  }, [countdown, phase, setPhase]);

  const startCamera = async () => {
    // A second tap while starting, or a start while running, does nothing.
    if (phaseRef.current === 'starting' || streamRef.current) return;
    setMessage(null);
    setPhase('starting');
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;
    const engine = createMovementEngine({ sensitivity });
    engineRef.current = engine;
    const diagnostics = diagnosticsRef.current;
    const pace = paceRef.current;
    diagnostics.reset();
    pace.reset();
    lastDetectAtRef.current = 0;
    lastMediaTimeRef.current = -1;
    outOfViewSinceRef.current = null;
    setBodyPaused(false);
    setCountdown(COUNTDOWN_SECONDS);

    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('This browser has no camera access. Touch play still works.');
      setPhase('stopped');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch {
      if (runId !== runIdRef.current) return;
      setMessage('The camera was not allowed. You can allow it in your browser settings and try again.');
      setPhase('stopped');
      return;
    }
    // Closed or stopped while the permission prompt was open: turn it straight off.
    if (runId !== runIdRef.current) {
      stopStream(stream);
      return;
    }
    streamRef.current = stream;
    ownerCounter += 1;
    releasesRef.current.push(
      claimCamera(`body-session-${ownerCounter}`, () =>
        stopForReasonRef.current('Another camera screen opened, so this one turned off.'),
      ),
      registerCameraTracks(stream),
    );
    // The camera can be turned off from outside (another app, a permission change).
    const onEnded = () =>
      stopForReasonRef.current('The camera stopped. Another app or a permission change may have turned it off.');
    for (const track of stream.getTracks()) {
      track.addEventListener?.('ended', onEnded);
      releasesRef.current.push(() => track.removeEventListener?.('ended', onEnded));
    }
    const video = videoRef.current;
    if (!video) {
      shutdown();
      setPhase('stopped');
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // Muted inline video normally plays; frames still arrive if play() rejects.
    }
    if (runId !== runIdRef.current) return;
    const landmarker = await getPoseLandmarker();
    if (runId !== runIdRef.current) return;
    if (!landmarker) {
      shutdown();
      setMessage('The body tracker could not load. Check your connection and try again.');
      setPhase('stopped');
      return;
    }
    releasesRef.current.push(registerTrackingLoop());
    setPhase('calibrating');

    // Trials need every animation frame: waits end and response windows close on them.
    const tickTrial = (now: number) => {
      if (trialModeRef.current && phaseRef.current === 'playing') {
        emitFrame({ nowMs: now, mediaTimeS: null, state: null, event: null });
      }
    };
    const loop = (now: number) => {
      if (runId !== runIdRef.current) return;
      rafRef.current = requestAnimationFrame(loop);
      if (now - lastDetectAtRef.current < pace.intervalMs) {
        tickTrial(now);
        return;
      }
      lastDetectAtRef.current = now;
      if (document.visibilityState === 'hidden') {
        diagnostics.recordSkip('hidden');
        return;
      }
      if (!video.videoWidth || video.readyState < 2) {
        diagnostics.recordSkip('notReady');
        tickTrial(now);
        return;
      }
      if (video.currentTime > 0 && video.currentTime === lastMediaTimeRef.current) {
        // No new camera frame since the last read.
        diagnostics.recordSkip('stale');
        tickTrial(now);
        return;
      }
      lastMediaTimeRef.current = video.currentTime;
      diagnostics.recordCameraFrame(now);
      const startedAt = performance.now();
      let landmarks = null;
      try {
        // With more than one person in view, the closest one is the player.
        landmarks = selectPrimaryPose(landmarker.detectForVideo(video, nextVideoTimestampMs(now)).landmarks);
      } catch {
        diagnostics.recordSkip('error');
      }
      const duration = performance.now() - startedAt;
      diagnostics.recordInference(now, duration);
      diagnostics.setDetectInterval(pace.record(duration));
      const { state, event } = engine.update(landmarks, now);
      diagnostics.setEngineStats(engine.getStats());
      setStatus(previous => (previous === state.status ? previous : state.status));
      const currentPhase = phaseRef.current;

      if (currentPhase === 'calibrating') {
        const progress = Math.round(state.calibrationProgress * 20) / 20;
        setCalibration(previous => (previous === progress ? previous : progress));
        if (state.status === 'ready') {
          if (trialModeRef.current) {
            // Trials hold their own still start and random wait, so no countdown.
            setPhase('playing');
            return;
          }
          setCountdown(COUNTDOWN_SECONDS);
          setPhase('countdown');
        }
        return;
      }

      if (currentPhase === 'playing' && trialModeRef.current) {
        if (event) diagnostics.recordProcessingLatency(performance.now() - now);
        // The points go to the head reading on this frame only and are not kept.
        emitFrame({ nowMs: now, mediaTimeS: video.currentTime, state, event, landmarks });
        return;
      }

      if (currentPhase === 'playing') {
        if (state.status === 'ready') {
          outOfViewSinceRef.current = null;
          setBodyPaused(previous => (previous ? false : previous));
          if (event) {
            diagnostics.recordProcessingLatency(performance.now() - now);
            emit(event.direction);
          }
        } else {
          outOfViewSinceRef.current ??= now;
          if (now - outOfViewSinceRef.current > OUT_OF_VIEW_PAUSE_MS) {
            setBodyPaused(previous => (previous ? previous : true));
          }
        }
      }
    };
    rafRef.current = requestAnimationFrame(loop);
  };

  const recalibrate = () => {
    engineRef.current.recalibrate('manual');
    setCalibration(0);
    setPhase('calibrating');
  };

  /** During trials the still reading is retaken in place; the trial screen restarts its round. */
  const recalibrateInTrials = useCallback(() => {
    engineRef.current.recalibrate('manual');
  }, []);

  const exitTrials = useCallback(() => {
    shutdown();
    gameProps.onMainMenu();
  }, [gameProps, shutdown]);

  const finishHeadScan = useCallback(
    (results: readonly HeadScanRoundResult[]) => {
      shutdown();
      setHeadResults(results);
      setPhase('summary');
    },
    [setPhase, shutdown],
  );

  const finishCustom = useCallback(() => {
    shutdown();
    setPhase('summary');
  }, [setPhase, shutdown]);

  const playHeadScanAgain = () => {
    setHeadResults(null);
    setPhase('intro');
  };

  const readDiagnostics = useCallback(() => diagnosticsRef.current.snapshot(performance.now()), []);

  const panelStyle = {
    color: theme.textColor,
    backgroundColor: 'rgba(2, 8, 12, 0.86)',
    border: `1px solid ${theme.textColor}2d`,
  };
  const buttonStyle = {
    color: theme.textColor,
    backgroundColor: `${theme.targetColor}22`,
    border: `1px solid ${theme.targetColor}bb`,
  };

  const showSetup = phase !== 'playing' && phase !== 'summary';
  const cameraHidden = phase === 'intro' || phase === 'stopped' || phase === 'summary';
  const largePreview = customLargePreview && phase === 'playing';

  return (
    <div className="relative min-h-screen" data-testid="body-swipe-session">
      {phase === 'playing' && trialMode && (
        <BodyReactionTrials
          kind={trialKind}
          gameProps={gameProps}
          subscribeFrames={subscribeFrames}
          readMediaTimeS={readMediaTimeS}
          onRecalibrate={recalibrateInTrials}
          onExit={exitTrials}
          onFinished={shutdown}
        />
      )}
      {phase === 'playing' && headMode && (
        <HeadScanCheck
          options={headOptions}
          subscribeFrames={subscribeFrames}
          readMediaTimeS={readMediaTimeS}
          onRecalibrate={recalibrateInTrials}
          onExit={exitTrials}
          onFinished={finishHeadScan}
        />
      )}
      {phase === 'summary' && headResults && (
        <HeadScanSummaryCard results={headResults} onPlayAgain={playHeadScanAgain} onMainMenu={gameProps.onMainMenu} />
      )}
      {(phase === 'playing' || phase === 'summary') &&
        customScreen?.render({
          subscribeFrames,
          readMediaTimeS,
          onRecalibrate: recalibrateInTrials,
          onExit: exitTrials,
          onFinished: finishCustom,
          setLargePreview: setCustomLargePreview,
        })}
      {phase === 'playing' && !trialMode && !headMode && !customMode && (
        <Game
          {...gameProps}
          inputMethod="body"
          bodyGestureSource={gestureSource}
          bodyPaused={bodyPaused}
        />
      )}

      {/* The camera picture stays on this device; it is shown so the player can frame themselves. */}
      <div
        className={
          showSetup
            ? 'mx-auto mt-6 w-full max-w-sm overflow-hidden rounded-2xl'
            : largePreview
              ? 'fixed left-1/2 top-28 z-50 w-56 -translate-x-1/2 overflow-hidden rounded-2xl sm:w-72'
              : 'fixed bottom-3 left-3 z-50 w-28 overflow-hidden rounded-xl sm:w-36'
        }
        style={{ border: `1px solid ${theme.textColor}2d`, display: cameraHidden ? 'none' : undefined }}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Your camera, shown only on this device"
          className="block w-full"
          style={{ transform: 'scaleX(-1)' }}
        />
      </div>

      {!cameraHidden && (
        <div
          className="fixed right-3 top-3 z-50 rounded-full px-3 py-1 text-xs"
          style={panelStyle}
          role="status"
        >
          Camera on · nothing is recorded
        </div>
      )}

      {phase === 'playing' && !trialMode && !headMode && !customMode && bodyPaused && (
        <div className="fixed inset-x-0 top-16 z-50 mx-auto max-w-sm rounded-xl px-4 py-3 text-center text-sm" style={panelStyle} role="alert">
          {STATUS_TEXT[status]} The round waits for you.
        </div>
      )}

      <div className="fixed bottom-3 right-3 z-50 max-w-xs" style={{ color: theme.textColor }}>
        <MovementDiagnosticsPanel
          read={readDiagnostics}
          active={!cameraHidden}
          feature={headMode || customMode ? modeName : `${modeName} (${bodyMode})`}
        />
      </div>

      {showSetup && (
        <div className="mx-auto mt-4 w-full max-w-sm rounded-2xl p-4" style={panelStyle}>
          <h2 className="text-lg font-bold">{modeName} ({headMode ? 'experimental' : 'beta'})</h2>
          {phase === 'intro' && customScreen && (
            <>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" style={{ opacity: 0.85 }} data-testid="custom-camera-intro">
                {customScreen.intro.map(line => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <button type="button" onClick={() => void startCamera()} className="mt-4 w-full rounded-xl px-3 py-2 text-sm" style={buttonStyle}>
                Turn on camera
              </button>
            </>
          )}
          {phase === 'intro' && headMode && (
            <>
              <p className="mt-2 text-xs uppercase tracking-[0.14em] opacity-70">Estimated head-orientation response training</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" style={{ opacity: 0.85 }} data-testid="head-scan-intro">
                <li>For players 18 or over. You set your age group on this device before choosing camera control.</li>
                <li>Clear a safe space around you. You will stay in place, but keep away from walls, furniture and other people.</li>
                <li>Prop the phone up at about chest height and stand about 2 metres back, so your head and shoulders are clearly in view.</li>
                <li>Face the phone. After a random wait an arrow shows on the left or right. Turn your head toward it, then face the phone again.</li>
                <li>A comfortable turn is enough. Never force your neck. Keep your shoulders and feet still: only the head turn counts.</li>
                <li>Pause or Exit at any time. Scoring stops whenever your head points are not clearly in view.</li>
                <li>This estimates which way your head turned. It does not measure eye gaze, peripheral vision or attention.</li>
                <li>{HEAD_SCAN_PRIVACY} Results show at the end and are not saved.</li>
              </ul>
              <fieldset className="mt-3">
                <legend className="text-xs uppercase tracking-[0.14em] opacity-70">Cue</legend>
                <div role="radiogroup" aria-label="Cue" className="mt-1 grid grid-cols-3 gap-1">
                  {HEAD_CUE_STYLES.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={headOptions.cueStyle === value}
                      onClick={() => setHeadOptions(options => ({ ...options, cueStyle: value }))}
                      className="rounded-xl px-2 py-2 text-xs"
                      style={{ ...buttonStyle, opacity: headOptions.cueStyle === value ? 1 : 0.6 }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset className="mt-3">
                <legend className="text-xs uppercase tracking-[0.14em] opacity-70">Turn needed</legend>
                <div role="radiogroup" aria-label="Turn needed" className="mt-1 grid grid-cols-3 gap-1">
                  {HEAD_SENSITIVITIES.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={headOptions.sensitivity === value}
                      onClick={() => setHeadOptions(options => ({ ...options, sensitivity: value }))}
                      className="rounded-xl px-2 py-2 text-xs"
                      style={{ ...buttonStyle, opacity: headOptions.sensitivity === value ? 1 : 0.6 }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={headOptions.practice}
                  onChange={event => setHeadOptions(options => ({ ...options, practice: event.target.checked }))}
                />
                Three practice cues first (not counted)
              </label>
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={headOptions.increasingDifficulty}
                  onChange={event => setHeadOptions(options => ({ ...options, increasingDifficulty: event.target.checked }))}
                />
                Harder as it goes (smaller arrows nearer the edge)
              </label>
              <button type="button" onClick={() => void startCamera()} className="mt-4 w-full rounded-xl px-3 py-2 text-sm" style={buttonStyle}>
                Turn on camera
              </button>
            </>
          )}
          {phase === 'intro' && !headMode && !customMode && (
            <>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm" style={{ opacity: 0.85 }}>
                <li>Prop the phone up and stand 2 to 3 metres back, so your shoulders and hips are in view.</li>
                <li>
                  {trialMode
                    ? 'Stand still in the middle. After a random wait a big cue shows. Move as soon as you see it, not before.'
                    : BODY_MODE_HOW_TO[bodyMode]}
                </li>
                {trialMode && (
                  <li>Times are camera estimates, kept apart from touch results. They are not laboratory reaction times.</li>
                )}
                <li>Clear a safe space around you first. You will move fast.</li>
                <li>Nothing is recorded or uploaded. The camera turns off when the round ends or you leave.</li>
              </ul>
              {trialMode && (
                <fieldset className="mt-3">
                  <legend className="text-xs uppercase tracking-[0.14em] opacity-70">Trial</legend>
                  <div role="radiogroup" aria-label="Trial" className="mt-1 grid gap-1">
                    {(['simple', 'choice'] as TrialKind[]).map(kind => (
                      <button
                        key={kind}
                        type="button"
                        role="radio"
                        aria-checked={trialKind === kind}
                        onClick={() => setTrialKind(kind)}
                        className="w-full rounded-xl px-3 py-2 text-left text-sm"
                        style={{ ...buttonStyle, opacity: trialKind === kind ? 1 : 0.6 }}
                      >
                        {BODY_TRIAL_KIND_NAMES[kind]}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              <button type="button" onClick={() => void startCamera()} className="mt-4 w-full rounded-xl px-3 py-2 text-sm" style={buttonStyle}>
                Turn on camera
              </button>
            </>
          )}
          {phase === 'starting' && <p className="mt-2 text-sm">Starting the camera and body tracker…</p>}
          {phase === 'calibrating' && (
            <>
              <p className="mt-2 text-sm">{status === 'ready' || status === 'calibrating' ? 'Stand still for a moment.' : STATUS_TEXT[status]}</p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: `${theme.textColor}22` }}>
                <div className="h-full" style={{ width: `${Math.round(calibration * 100)}%`, backgroundColor: theme.targetColor }} />
              </div>
            </>
          )}
          {phase === 'countdown' && (
            <>
              <p className="mt-2 text-3xl font-bold text-center" aria-live="polite">{countdown}</p>
              <button type="button" onClick={recalibrate} className="mt-2 w-full rounded-xl px-3 py-2 text-sm" style={buttonStyle}>
                Take the still reading again
              </button>
            </>
          )}
          {phase === 'stopped' && (
            <>
              {message && <p className="mt-2 text-sm">{message}</p>}
              <button type="button" onClick={() => void startCamera()} className="mt-4 w-full rounded-xl px-3 py-2 text-sm" style={buttonStyle}>
                Turn on camera again
              </button>
            </>
          )}
          <button type="button" onClick={gameProps.onMainMenu} className="mt-2 w-full rounded-xl px-3 py-2 text-sm" style={{ ...buttonStyle, backgroundColor: 'transparent' }}>
            Back to menu
          </button>
        </div>
      )}
    </div>
  );
};
