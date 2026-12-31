import { getModeManifest } from '../config/modeManifest';
import type {
  CrowdNoiseLevel,
  CueStyle,
  GameModeType,
  SoundTrainingSettings,
} from '../types/game';

export type { CrowdNoiseLevel, CueStyle, SoundTrainingSettings };

/**
 * Sound cues and crowd-noise training.
 *
 * Every sound here is synthesized with the Web Audio API, so it needs no audio
 * files and works the same on every theme. The engine is shared by the game
 * screen (cues and crowd during a round) and the start screen (sound preview).
 */

export type SoundCueKind = 'go' | 'left' | 'right' | 'up' | 'down';

export const DEFAULT_SOUND_TRAINING_SETTINGS: SoundTrainingSettings = {
  cueStyle: 'visual',
  crowdNoise: 'off',
};

export const SOUND_TRAINING_STORAGE_KEY = 'gamespeed:sound-training:v1';

const CUE_STYLES: CueStyle[] = ['visual', 'soundAndVisual', 'soundOnly'];
const CROWD_LEVELS: CrowdNoiseLevel[] = ['off', 'light', 'loud'];

export const isCueStyle = (value: unknown): value is CueStyle =>
  typeof value === 'string' && CUE_STYLES.includes(value as CueStyle);

export const isCrowdNoiseLevel = (value: unknown): value is CrowdNoiseLevel =>
  typeof value === 'string' && CROWD_LEVELS.includes(value as CrowdNoiseLevel);

export const normalizeSoundTrainingSettings = (value: unknown): SoundTrainingSettings => {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_SOUND_TRAINING_SETTINGS };
  const raw = value as Partial<SoundTrainingSettings>;
  return {
    cueStyle: isCueStyle(raw.cueStyle) ? raw.cueStyle : DEFAULT_SOUND_TRAINING_SETTINGS.cueStyle,
    crowdNoise: isCrowdNoiseLevel(raw.crowdNoise)
      ? raw.crowdNoise
      : DEFAULT_SOUND_TRAINING_SETTINGS.crowdNoise,
  };
};

export const loadSoundTrainingSettings = (): SoundTrainingSettings => {
  try {
    const raw = localStorage.getItem(SOUND_TRAINING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOUND_TRAINING_SETTINGS };
    return normalizeSoundTrainingSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SOUND_TRAINING_SETTINGS };
  }
};

export const saveSoundTrainingSettings = (settings: SoundTrainingSettings) => {
  try {
    localStorage.setItem(SOUND_TRAINING_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage failures (private mode / quota).
  }
};

export const usesSound = (settings: SoundTrainingSettings) =>
  settings.cueStyle !== 'visual' || settings.crowdNoise !== 'off';

/**
 * Which cue styles a mode can run.
 * - Sequence Memory has its own phase sounds and Calm Focus is a calm drill: visual only.
 * - Swipe Strike can run sound only, because the sound can carry the direction.
 * - Every other mode can add a start sound to each visual cue.
 */
export const getModeSoundCueSupport = (mode: GameModeType): CueStyle => {
  const manifest = getModeManifest(mode);
  if (manifest.gameplayMechanicType === 'sequence' || mode === 'calmFocus') return 'visual';
  if (manifest.gameplayMechanicType === 'swipe') return 'soundOnly';
  return 'soundAndVisual';
};

const CUE_STYLE_RANK: Record<CueStyle, number> = { visual: 0, soundAndVisual: 1, soundOnly: 2 };

/** The cue style a round actually uses: the player's pick, capped at what the mode supports. */
export const resolveCueStyleForMode = (mode: GameModeType, requested: CueStyle): CueStyle => {
  const supported = getModeSoundCueSupport(mode);
  return CUE_STYLE_RANK[requested] <= CUE_STYLE_RANK[supported] ? requested : supported;
};

/** Crowd noise is skipped in Calm Focus and in low-stimulation sessions. */
export const resolveCrowdNoiseForMode = (
  mode: GameModeType,
  requested: CrowdNoiseLevel,
  lowStimulus: boolean,
): CrowdNoiseLevel => {
  if (lowStimulus || mode === 'calmFocus') return 'off';
  return requested;
};

export interface ToneStep {
  /** Seconds after the cue starts. */
  at: number;
  duration: number;
  frequency: number;
  glideTo?: number;
  type: OscillatorType;
  gain: number;
}

export interface SoundCuePattern {
  steps: ToneStep[];
  /** Stereo position from -1 (left) to 1 (right); only noticeable on headphones. */
  pan: number;
}

/**
 * Each direction has its own shape so it can be told apart on a single phone speaker:
 * up rises, down falls, left is two low beeps, right is two high beeps.
 * Every pattern finishes inside 170 ms so the call lands before the swipe window opens.
 */
export const SOUND_CUE_PATTERNS: Record<SoundCueKind, SoundCuePattern> = {
  go: {
    steps: [{ at: 0, duration: 0.07, frequency: 1180, type: 'square', gain: 0.08 }],
    pan: 0,
  },
  up: {
    steps: [{ at: 0, duration: 0.14, frequency: 620, glideTo: 1320, type: 'triangle', gain: 0.12 }],
    pan: 0,
  },
  down: {
    steps: [{ at: 0, duration: 0.14, frequency: 900, glideTo: 300, type: 'triangle', gain: 0.12 }],
    pan: 0,
  },
  left: {
    steps: [
      { at: 0, duration: 0.06, frequency: 392, type: 'square', gain: 0.09 },
      { at: 0.1, duration: 0.06, frequency: 392, type: 'square', gain: 0.09 },
    ],
    pan: -0.85,
  },
  right: {
    steps: [
      { at: 0, duration: 0.06, frequency: 988, type: 'square', gain: 0.09 },
      { at: 0.1, duration: 0.06, frequency: 988, type: 'square', gain: 0.09 },
    ],
    pan: 0.85,
  },
};

export const getSoundCuePatternLength = (kind: SoundCueKind) =>
  Math.max(...SOUND_CUE_PATTERNS[kind].steps.map(step => step.at + step.duration));

export const CROWD_NOISE_GAIN: Record<CrowdNoiseLevel, number> = {
  off: 0,
  light: 0.05,
  loud: 0.14,
};

export const SOUND_TRAINING_LABELS = {
  cueStyle: {
    visual: 'See it',
    soundAndVisual: 'See and hear it',
    soundOnly: 'Hear it only',
  } satisfies Record<CueStyle, string>,
  crowdNoise: {
    off: 'Off',
    light: 'Light crowd',
    loud: 'Loud crowd',
  } satisfies Record<CrowdNoiseLevel, string>,
};

// ---------- Playback engine ----------

let audioContext: AudioContext | null = null;
let muted = false;
let crowd: { stop: () => void; level: CrowdNoiseLevel } | null = null;

const getContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  if (audioContext) return audioContext;
  const ContextCtor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!ContextCtor) return null;
  try {
    audioContext = new ContextCtor();
  } catch {
    return null;
  }
  return audioContext;
};

/**
 * Call from a tap (for example the round's start button). Phones only allow sound
 * after the player touches the page, so this wakes the audio engine up in that tap.
 */
export const primeSoundCues = () => {
  const context = getContext();
  if (context && context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }
};

export const setSoundCuesMuted = (nextMuted: boolean) => {
  muted = nextMuted;
  if (muted) stopCrowdNoise();
};

export const isSoundCueEngineAvailable = () => getContext() !== null;

export const playSoundCue = (kind: SoundCueKind) => {
  if (muted) return;
  const context = getContext();
  if (!context) return;
  if (context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }

  const pattern = SOUND_CUE_PATTERNS[kind];
  const startedAt = context.currentTime + 0.005;
  let output: AudioNode = context.destination;
  if (pattern.pan !== 0 && typeof context.createStereoPanner === 'function') {
    const panner = context.createStereoPanner();
    panner.pan.setValueAtTime(pattern.pan, startedAt);
    panner.connect(context.destination);
    output = panner;
  }

  for (const step of pattern.steps) {
    const stepStart = startedAt + step.at;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = step.type;
    oscillator.frequency.setValueAtTime(step.frequency, stepStart);
    if (step.glideTo) {
      oscillator.frequency.exponentialRampToValueAtTime(step.glideTo, stepStart + step.duration);
    }
    gain.gain.setValueAtTime(0.0001, stepStart);
    gain.gain.exponentialRampToValueAtTime(step.gain, stepStart + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, stepStart + step.duration);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start(stepStart);
    oscillator.stop(stepStart + step.duration + 0.02);
  }
};

/** Plays the four direction calls in order so a player can learn them before a round. */
export const previewDirectionCues = (): (() => void) => {
  const order: SoundCueKind[] = ['left', 'right', 'up', 'down'];
  const timers = order.map((kind, index) =>
    setTimeout(() => playSoundCue(kind), index * 650),
  );
  return () => timers.forEach(timer => clearTimeout(timer));
};

const buildCrowdBuffer = (context: AudioContext) => {
  // Four seconds of pink-ish noise, which reads as a crowd once filtered.
  const length = Math.floor(context.sampleRate * 4);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
    }
  }
  return buffer;
};

/** Starts looping crowd noise at the chosen level. Calling again changes the level. */
export const startCrowdNoise = (level: CrowdNoiseLevel) => {
  if (level === 'off' || muted) {
    stopCrowdNoise();
    return;
  }
  if (crowd?.level === level) return;
  stopCrowdNoise();

  const context = getContext();
  if (!context) return;
  if (context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }

  const source = context.createBufferSource();
  source.buffer = buildCrowdBuffer(context);
  source.loop = true;

  const bandpass = context.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.value = 900;
  bandpass.Q.value = 0.6;

  const master = context.createGain();
  const targetGain = CROWD_NOISE_GAIN[level];
  master.gain.setValueAtTime(0.0001, context.currentTime);
  master.gain.exponentialRampToValueAtTime(targetGain, context.currentTime + 0.8);

  // A slow swell so the crowd rises and falls like a real stand.
  const swell = context.createOscillator();
  const swellDepth = context.createGain();
  swell.frequency.value = 0.13;
  swellDepth.gain.value = targetGain * 0.45;
  swell.connect(swellDepth);
  swellDepth.connect(master.gain);

  source.connect(bandpass);
  bandpass.connect(master);
  master.connect(context.destination);
  source.start();
  swell.start();

  crowd = {
    level,
    stop: () => {
      const now = context.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        source.stop(now + 0.3);
        swell.stop(now + 0.3);
      } catch {
        // Already stopped.
      }
    },
  };
};

export const stopCrowdNoise = () => {
  crowd?.stop();
  crowd = null;
};

/** Test helper: forget the engine so each test starts clean. */
export const resetSoundCueEngineForTests = () => {
  stopCrowdNoise();
  audioContext = null;
  muted = false;
};

/**
 * Sound-only Swipe Strike: a moving target would show the direction, so the target
 * holds still at the middle of its path and only the sound tells the player which way.
 */
export const holdSwipeTargetStill = <
  T extends {
    x: number;
    y: number;
    movement?: { fromX: number; fromY: number; toX: number; toY: number };
  },
>(
  target: T,
): T => {
  if (!target.movement) return target;
  const midX = (target.movement.fromX + target.movement.toX) / 2;
  const midY = (target.movement.fromY + target.movement.toY) / 2;
  return {
    ...target,
    x: midX,
    y: midY,
    movement: { fromX: midX, fromY: midY, toX: midX, toY: midY },
  };
};

export const getSpawnSoundCue = (
  swipeDirection: 'left' | 'right' | 'up' | 'down' | undefined,
): SoundCueKind => swipeDirection ?? 'go';
