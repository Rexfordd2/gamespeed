import type { CommandPolicy, VoiceCommand } from './voiceControl';

/**
 * GameSpeed voice: which commands each training state allows, and the Call It
 * answer drill. Every command here also has a tap button. The microphone is
 * off; everything is tried with the mock adapter (voice lab and tests).
 *
 * Saved results: ending a session early ("stop" while a session runs) would
 * record a round in the athlete's stats, and "cancel" throws the round away,
 * so both need a tap on Confirm. Saving, sharing and deleting are never voice
 * commands.
 */
export type GameSpeedVoiceContext =
  | 'training_ready'
  | 'training_countdown'
  | 'training_running'
  | 'training_paused'
  | 'training_finished'
  | 'call_it_running';

export const GAMESPEED_VOICE_POLICIES: Record<GameSpeedVoiceContext, CommandPolicy> = {
  training_ready: { start: 'countdown', recalibrate: 'immediate', repeat: 'immediate' },
  training_countdown: { stop: 'immediate', cancel: 'immediate' },
  training_running: { pause: 'immediate', repeat: 'immediate', stop: 'confirm_by_tap', cancel: 'confirm_by_tap' },
  training_paused: { resume: 'countdown', recalibrate: 'immediate', next: 'confirm_by_tap', stop: 'confirm_by_tap', cancel: 'confirm_by_tap' },
  training_finished: { start: 'countdown', next: 'immediate', repeat: 'immediate' },
  // In Call It the answers are words, so only pause and a confirmed stop are commands.
  call_it_running: { pause: 'immediate', stop: 'confirm_by_tap' },
};

export const GAMESPEED_VOICE_CONTEXT_LABELS: Record<GameSpeedVoiceContext, string> = {
  training_ready: 'Training, ready',
  training_countdown: 'Training, countdown',
  training_running: 'Training, in a session',
  training_paused: 'Training, paused',
  training_finished: 'Training, session over',
  call_it_running: 'Call It drill, running',
};

export const GAMESPEED_VOICE_EFFECTS: Partial<Record<GameSpeedVoiceContext, Partial<Record<VoiceCommand, string>>>> = {
  training_ready: { start: 'Starts the countdown, then the session.', recalibrate: 'Restarts body tracking.', repeat: 'Plays the instructions again.' },
  training_countdown: { stop: 'Ends the countdown. Nothing is recorded.', cancel: 'Ends the countdown. Nothing is recorded.' },
  training_running: {
    pause: 'Pauses the session.',
    stop: 'Ends the session now and records the round so far, after you tap Confirm.',
    cancel: 'Throws this round away, after you tap Confirm.',
  },
  training_paused: {
    resume: 'Resumes after a countdown.',
    next: 'Skips to the next drill and ends this round, after you tap Confirm.',
    stop: 'Ends the session and records the round so far, after you tap Confirm.',
    cancel: 'Throws this round away, after you tap Confirm.',
  },
  training_finished: { start: 'Starts another session after a countdown.', next: 'Opens the next drill.' },
  call_it_running: { pause: 'Pauses the drill.', stop: 'Ends the drill after you tap Confirm.' },
};

export const GAMESPEED_NEVER_BY_VOICE = ['save', 'share', 'delete', 'submit'] as const;

/* ------------------------------------------------------------------------ */
/* Call It: say the direction you see.                                       */
/* ------------------------------------------------------------------------ */

export const CALL_IT_VERSION = 'call-it-v1';

export type CallItCue = 'left' | 'right' | 'up' | 'down';

export const CALL_IT_CUES: readonly CallItCue[] = ['left', 'right', 'up', 'down'];

/** Only these exact words count. Sound-alikes are not guessed. */
export const CALL_IT_WORDS: Record<CallItCue, readonly string[]> = {
  left: ['left'],
  right: ['right'],
  up: ['up'],
  down: ['down'],
};

export interface CallItRules {
  /** No answer by then is a miss. */
  responseWindowMs: number;
  /** An answer this soon after the cue is treated as a guess. */
  minPlausibleMs: number;
}

export const CALL_IT_RULES: CallItRules = { responseWindowMs: 3000, minPlausibleMs: 150 };

export type CallItOutcome =
  | { kind: 'correct'; cue: CallItCue; said: CallItCue; source: 'voice' | 'tap'; elapsedMs: number }
  | { kind: 'wrong'; cue: CallItCue; said: CallItCue; source: 'voice' | 'tap'; elapsedMs: number }
  | { kind: 'early'; cue: CallItCue; said: CallItCue }
  | { kind: 'unclear'; cue: CallItCue; heard: string }
  | { kind: 'missed'; cue: CallItCue };

const WORD_TO_CUE = new Map<string, CallItCue>(
  CALL_IT_CUES.flatMap(cue => CALL_IT_WORDS[cue].map(word => [word, cue] as const)),
);

/** One word answer only; a phrase like "left right" is unclear, not a guess. */
export function callItAnswer(phrase: string): CallItCue | null {
  const words = phrase.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length !== 1) return null;
  return WORD_TO_CUE.get(words[0]) ?? null;
}

/**
 * One Call It cue. Times are on the performance.now() clock. The time is
 * "speech-estimated": it runs from the frame that showed the cue to when the
 * browser delivered the recognized word, so it includes the recognizer's own
 * delay. It is never a reaction time and is never compared with touch or body
 * results or kept as a best.
 */
export function createCallItTrial(cue: CallItCue, presentedAtMs: number, rules: CallItRules = CALL_IT_RULES) {
  let outcome: CallItOutcome | null = null;
  return {
    cue,
    presentedAtMs,
    get outcome() {
      return outcome;
    },
    /** First phrase after the cue decides; later phrases are ignored. */
    hear: (phrase: { text: string; atMs: number }): CallItOutcome | null => {
      if (outcome) return null;
      if (phrase.atMs < presentedAtMs) return null;
      const elapsed = phrase.atMs - presentedAtMs;
      if (elapsed > rules.responseWindowMs) {
        outcome = { kind: 'missed', cue };
        return outcome;
      }
      const said = callItAnswer(phrase.text);
      if (!said) {
        outcome = { kind: 'unclear', cue, heard: phrase.text };
      } else if (elapsed < rules.minPlausibleMs) {
        outcome = { kind: 'early', cue, said };
      } else {
        outcome = { kind: said === cue ? 'correct' : 'wrong', cue, said, source: 'voice', elapsedMs: Math.round(elapsed) };
      }
      return outcome;
    },
    /** Call on each tick; a cue with no answer in time is a miss. */
    expire: (nowMs: number): CallItOutcome | null => {
      if (outcome || nowMs - presentedAtMs <= rules.responseWindowMs) return null;
      outcome = { kind: 'missed', cue };
      return outcome;
    },
    /** The tap answer (the non-voice alternative). */
    tapAnswer: (said: CallItCue, atMs: number): CallItOutcome | null => {
      if (outcome) return null;
      const elapsed = atMs - presentedAtMs;
      if (elapsed > rules.responseWindowMs) outcome = { kind: 'missed', cue };
      else outcome = { kind: said === cue ? 'correct' : 'wrong', cue, said, source: 'tap', elapsedMs: Math.round(Math.max(0, elapsed)) };
      return outcome;
    },
  };
}

export interface CallItSummary {
  version: typeof CALL_IT_VERSION;
  cues: number;
  correct: number;
  wrong: number;
  early: number;
  unclear: number;
  missed: number;
  /** Median of correct spoken answers, speech-estimated. Null with fewer than 3. Tap answers are left out. */
  medianSpeechEstimatedMs: number | null;
  label: 'speech-estimated';
}

export function summarizeCallIt(outcomes: CallItOutcome[]): CallItSummary {
  const count = (kind: CallItOutcome['kind']) => outcomes.filter(o => o.kind === kind).length;
  const times = outcomes
    .flatMap(o => (o.kind === 'correct' && o.source === 'voice' ? [o.elapsedMs] : []))
    .sort((a, b) => a - b);
  let median: number | null = null;
  if (times.length >= 3) {
    const mid = Math.floor(times.length / 2);
    median = times.length % 2 ? times[mid] : Math.round((times[mid - 1] + times[mid]) / 2);
  }
  return {
    version: CALL_IT_VERSION,
    cues: outcomes.length,
    correct: count('correct'),
    wrong: count('wrong'),
    early: count('early'),
    unclear: count('unclear'),
    missed: count('missed'),
    medianSpeechEstimatedMs: median,
    label: 'speech-estimated',
  };
}
