import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CROWD_NOISE_GAIN,
  DEFAULT_SOUND_TRAINING_SETTINGS,
  SOUND_CUE_PATTERNS,
  SOUND_TRAINING_STORAGE_KEY,
  getModeSoundCueSupport,
  getSoundCuePatternLength,
  getSpawnSoundCue,
  holdSwipeTargetStill,
  loadSoundTrainingSettings,
  normalizeSoundTrainingSettings,
  playSoundCue,
  resetSoundCueEngineForTests,
  resolveCrowdNoiseForMode,
  resolveCueStyleForMode,
  saveSoundTrainingSettings,
  setSoundCuesMuted,
  startCrowdNoise,
  stopCrowdNoise,
  usesSound,
} from '../utils/soundCues';
import { GameModeType } from '../types/game';

class FakeParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
  cancelScheduledValues = vi.fn();
}

class FakeNode {
  connect = vi.fn();
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
  frequency = new FakeParam();
  start = vi.fn();
  stop = vi.fn();
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakePanner extends FakeNode {
  pan = new FakeParam();
}

class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  start = vi.fn();
  stop = vi.fn();
}

class FakeFilter extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam();
  Q = new FakeParam();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  oscillators: FakeOscillator[] = [];
  panners: FakePanner[] = [];
  sources: FakeBufferSource[] = [];
  resume = vi.fn(() => Promise.resolve());

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createOscillator() {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  createGain() {
    return new FakeGain();
  }

  createStereoPanner() {
    const panner = new FakePanner();
    this.panners.push(panner);
    return panner;
  }

  createBiquadFilter() {
    return new FakeFilter();
  }

  createBufferSource() {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }

  createBuffer(channels: number, length: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      getChannelData: (channel: number) => data[channel],
    };
  }
}

const ALL_MODES: GameModeType[] = [
  'reactionBenchmark',
  'quickTap',
  'multiTarget',
  'swipeStrike',
  'holdTrack',
  'sequenceMemory',
  'peripheralPulse',
  'calmFocus',
];

describe('sound training settings', () => {
  afterEach(() => {
    localStorage.removeItem(SOUND_TRAINING_STORAGE_KEY);
  });

  it('defaults to on-screen cues with no crowd', () => {
    expect(loadSoundTrainingSettings()).toEqual({ cueStyle: 'visual', crowdNoise: 'off' });
    expect(usesSound(DEFAULT_SOUND_TRAINING_SETTINGS)).toBe(false);
  });

  it('saves and loads the player choice', () => {
    saveSoundTrainingSettings({ cueStyle: 'soundOnly', crowdNoise: 'loud' });
    expect(loadSoundTrainingSettings()).toEqual({ cueStyle: 'soundOnly', crowdNoise: 'loud' });
  });

  it('drops unknown or broken stored values', () => {
    expect(normalizeSoundTrainingSettings({ cueStyle: 'smell', crowdNoise: 'deafening' })).toEqual(
      DEFAULT_SOUND_TRAINING_SETTINGS,
    );
    localStorage.setItem(SOUND_TRAINING_STORAGE_KEY, '{not json');
    expect(loadSoundTrainingSettings()).toEqual(DEFAULT_SOUND_TRAINING_SETTINGS);
  });

  it('counts crowd noise alone as using sound', () => {
    expect(usesSound({ cueStyle: 'visual', crowdNoise: 'light' })).toBe(true);
  });
});

describe('which modes take sound cues', () => {
  it('runs sound only in Swipe Strike, where the sound carries the direction', () => {
    expect(getModeSoundCueSupport('swipeStrike')).toBe('soundOnly');
    expect(resolveCueStyleForMode('swipeStrike', 'soundOnly')).toBe('soundOnly');
  });

  it('caps other tap modes at sound plus sight', () => {
    for (const mode of ['reactionBenchmark', 'quickTap', 'multiTarget', 'holdTrack', 'peripheralPulse'] as const) {
      expect(resolveCueStyleForMode(mode, 'soundOnly')).toBe('soundAndVisual');
      expect(resolveCueStyleForMode(mode, 'soundAndVisual')).toBe('soundAndVisual');
    }
  });

  it('keeps Sequence Memory and Calm Focus visual', () => {
    expect(resolveCueStyleForMode('sequenceMemory', 'soundOnly')).toBe('visual');
    expect(resolveCueStyleForMode('calmFocus', 'soundAndVisual')).toBe('visual');
  });

  it('never raises a mode above the player choice', () => {
    for (const mode of ALL_MODES) {
      expect(resolveCueStyleForMode(mode, 'visual')).toBe('visual');
    }
  });

  it('turns crowd noise off for Calm Focus and low-stimulation sessions', () => {
    expect(resolveCrowdNoiseForMode('quickTap', 'loud', false)).toBe('loud');
    expect(resolveCrowdNoiseForMode('calmFocus', 'loud', false)).toBe('off');
    expect(resolveCrowdNoiseForMode('reactionBenchmark', 'light', true)).toBe('off');
  });
});

describe('sound cue patterns', () => {
  it('gives every direction its own shape', () => {
    const signatures = (['left', 'right', 'up', 'down'] as const).map(kind =>
      JSON.stringify(
        SOUND_CUE_PATTERNS[kind].steps.map(step => [step.at, step.frequency, step.glideTo ?? null]),
      ),
    );
    expect(new Set(signatures).size).toBe(4);
  });

  it('finishes each call before the swipe window opens', () => {
    for (const kind of ['go', 'left', 'right', 'up', 'down'] as const) {
      expect(getSoundCuePatternLength(kind)).toBeLessThanOrEqual(0.17);
    }
  });

  it('pans left and right calls for headphone players', () => {
    expect(SOUND_CUE_PATTERNS.left.pan).toBeLessThan(0);
    expect(SOUND_CUE_PATTERNS.right.pan).toBeGreaterThan(0);
  });

  it('maps a swipe target to its direction call and others to the go call', () => {
    expect(getSpawnSoundCue('up')).toBe('up');
    expect(getSpawnSoundCue(undefined)).toBe('go');
  });

  it('holds a sound-only swipe target still at the middle of its path', () => {
    const still = holdSwipeTargetStill({
      x: 20,
      y: 50,
      movement: { fromX: 20, fromY: 50, toX: 48, toY: 50 },
    });
    expect(still.x).toBe(34);
    expect(still.y).toBe(50);
    expect(still.movement).toEqual({ fromX: 34, fromY: 50, toX: 34, toY: 50 });
  });
});

describe('sound cue playback', () => {
  beforeEach(() => {
    FakeAudioContext.instances = [];
    resetSoundCueEngineForTests();
    vi.stubGlobal('AudioContext', FakeAudioContext as unknown as typeof AudioContext);
  });

  afterEach(() => {
    resetSoundCueEngineForTests();
    vi.unstubAllGlobals();
  });

  it('plays one tone per step and pans the left call', () => {
    playSoundCue('left');
    const context = FakeAudioContext.instances[0];
    expect(context.oscillators).toHaveLength(SOUND_CUE_PATTERNS.left.steps.length);
    expect(context.panners).toHaveLength(1);
    expect(context.panners[0].pan.setValueAtTime).toHaveBeenCalledWith(
      SOUND_CUE_PATTERNS.left.pan,
      expect.any(Number),
    );
  });

  it('plays the up call as a rising sweep without panning', () => {
    playSoundCue('up');
    const context = FakeAudioContext.instances[0];
    expect(context.oscillators).toHaveLength(1);
    expect(context.panners).toHaveLength(0);
    expect(context.oscillators[0].frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      1320,
      expect.any(Number),
    );
  });

  it('stays silent while the game is muted', () => {
    setSoundCuesMuted(true);
    playSoundCue('go');
    const context = FakeAudioContext.instances[0];
    expect(context?.oscillators ?? []).toHaveLength(0);
  });

  it('wakes a suspended audio engine before playing', () => {
    playSoundCue('go');
    const context = FakeAudioContext.instances[0];
    context.state = 'suspended';
    playSoundCue('go');
    expect(context.resume).toHaveBeenCalled();
  });

  it('starts one looping crowd and stops it', () => {
    startCrowdNoise('loud');
    startCrowdNoise('loud');
    const context = FakeAudioContext.instances[0];
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].loop).toBe(true);
    expect(context.sources[0].start).toHaveBeenCalled();

    stopCrowdNoise();
    expect(context.sources[0].stop).toHaveBeenCalled();
  });

  it('swaps the crowd when the level changes, and stops it when muted', () => {
    startCrowdNoise('light');
    startCrowdNoise('loud');
    const context = FakeAudioContext.instances[0];
    expect(context.sources).toHaveLength(2);
    expect(context.sources[0].stop).toHaveBeenCalled();

    setSoundCuesMuted(true);
    expect(context.sources[1].stop).toHaveBeenCalled();
    startCrowdNoise('loud');
    expect(context.sources).toHaveLength(2);
  });

  it('keeps the loud crowd louder than the light crowd', () => {
    expect(CROWD_NOISE_GAIN.off).toBe(0);
    expect(CROWD_NOISE_GAIN.loud).toBeGreaterThan(CROWD_NOISE_GAIN.light);
  });
});
