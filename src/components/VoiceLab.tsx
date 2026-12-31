import { useEffect, useMemo, useRef, useState } from 'react';
import { VoiceControlBar } from './VoiceControlBar';
import { useVoiceController } from './useVoiceController';
import {
  VOICE_COMMANDS,
  VOICE_COMMAND_LABELS,
  createMockVoiceAdapter,
  type VoiceIntent,
  type VoiceProbe,
} from '../input/voiceControl';
import {
  CALL_IT_CUES,
  GAMESPEED_VOICE_CONTEXT_LABELS,
  GAMESPEED_VOICE_EFFECTS,
  GAMESPEED_VOICE_POLICIES,
  createCallItTrial,
  summarizeCallIt,
  type CallItCue,
  type CallItOutcome,
  type GameSpeedVoiceContext,
} from '../input/voiceTraining';
import { bodyModeAccess, loadBodyControlSettings } from '../utils/ageGate';
import { LoudnessLabPanel } from './LoudnessLabPanel';

type Scenario = 'ready' | 'permission_required' | 'permission_denied' | 'unsupported' | 'language_pack';

const SCENARIOS: Record<Scenario, { label: string; probe: VoiceProbe }> = {
  ready: { label: 'Microphone already allowed', probe: { status: 'ready', reason: null } },
  permission_required: { label: 'Browser will ask', probe: { status: 'permission_required', reason: 'permission_prompt' } },
  permission_denied: { label: 'Microphone blocked', probe: { status: 'permission_denied', reason: 'permission_blocked' } },
  unsupported: { label: 'No local recognition (iPhone, Android)', probe: { status: 'unsupported', reason: 'no_local_recognition' } },
  language_pack: { label: 'Language pack not installed', probe: { status: 'unavailable', reason: 'language_pack_missing' } },
};

const smallButton = 'rounded-xl border border-white/20 px-3 py-1.5 text-sm';
const now = () => performance.now();

/**
 * Preview-only voice lab (VITE_ENABLE_VOICE_LAB, ?view=voice-lab). Every
 * "heard" phrase is tapped or typed and goes through the mock adapter. The
 * microphone is never used. Adults only, like body control.
 */
export const VoiceLab = () => {
  const access = bodyModeAccess(loadBodyControlSettings().ageGroup);
  if (!access.allowed) {
    return (
      <main className="mx-auto max-w-xl p-6 text-white" data-testid="voice-lab-blocked">
        <h1 className="text-xl font-semibold">Voice lab</h1>
        <p className="mt-2 text-sm">The voice lab is for players 18 or over. Pick your age group in Body control first.</p>
      </main>
    );
  }
  return <VoiceLabInner />;
};

const VoiceLabInner = () => {
  const [scenario, setScenario] = useState<Scenario>('permission_required');
  const [context, setContext] = useState<GameSpeedVoiceContext>('training_ready');
  const [typed, setTyped] = useState('');
  const [intents, setIntents] = useState<VoiceIntent[]>([]);
  const [cue, setCue] = useState<CallItCue | null>(null);
  const [outcomes, setOutcomes] = useState<CallItOutcome[]>([]);
  const trialRef = useRef<ReturnType<typeof createCallItTrial> | null>(null);

  const adapter = useMemo(() => createMockVoiceAdapter({ probe: SCENARIOS[scenario].probe }), [scenario]);

  const record = (outcome: CallItOutcome | null) => {
    if (!outcome) return;
    setOutcomes(prev => [outcome, ...prev].slice(0, 20));
    setCue(null);
    trialRef.current = null;
  };

  const voice = useVoiceController({
    adapter,
    policy: GAMESPEED_VOICE_POLICIES[context],
    onIntent: intent => setIntents(prev => [intent, ...prev].slice(0, 10)),
    onPhrase: phrase => {
      if (context !== 'call_it_running' || !trialRef.current) return;
      record(trialRef.current.hear(phrase));
    },
  });

  useEffect(() => {
    if (context !== 'call_it_running') return undefined;
    const id = window.setInterval(() => {
      if (trialRef.current) record(trialRef.current.expire(now()));
    }, 200);
    return () => window.clearInterval(id);
  }, [context]);

  const showCue = () => {
    const next = CALL_IT_CUES[Math.floor(Math.random() * CALL_IT_CUES.length)];
    trialRef.current = createCallItTrial(next, now());
    setCue(next);
  };

  const summary = summarizeCallIt(outcomes);

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-white" data-testid="voice-lab">
      <h1 className="text-xl font-semibold">Voice lab</h1>
      <p className="text-sm opacity-80">Test only. Nothing here uses the microphone. Phrases you tap or type are treated as if they were heard.</p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          <span className="block text-xs opacity-70">Browser situation</span>
          <select className="mt-1 w-full rounded-xl bg-black/40 p-2" value={scenario} onChange={e => setScenario(e.target.value as Scenario)} data-testid="voice-lab-scenario">
            {(Object.keys(SCENARIOS) as Scenario[]).map(key => (
              <option key={key} value={key}>
                {SCENARIOS[key].label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs opacity-70">Screen</span>
          <select className="mt-1 w-full rounded-xl bg-black/40 p-2" value={context} onChange={e => setContext(e.target.value as GameSpeedVoiceContext)} data-testid="voice-lab-context">
            {(Object.keys(GAMESPEED_VOICE_POLICIES) as GameSpeedVoiceContext[]).map(key => (
              <option key={key} value={key}>
                {GAMESPEED_VOICE_CONTEXT_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <VoiceControlBar
        state={voice.state}
        effects={GAMESPEED_VOICE_EFFECTS[context]}
        onActivate={voice.activate}
        onDeactivate={voice.deactivate}
        onTap={voice.tap}
        onConfirm={voice.confirm}
        onDismiss={voice.dismiss}
      />

      {context === 'call_it_running' ? (
        <section className="rounded-2xl border border-white/15 p-3 text-sm" aria-label="Call It" data-testid="voice-lab-call-it">
          <h2 className="text-xs uppercase tracking-wide opacity-70">Call It</h2>
          <p className="mt-2 text-3xl font-semibold" data-testid="voice-lab-cue">
            {cue ? cue.toUpperCase() : 'Tap Show cue'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={smallButton} onClick={showCue} data-testid="voice-lab-show-cue">
              Show cue
            </button>
            {CALL_IT_CUES.map(c => (
              <button key={c} type="button" className={smallButton} onClick={() => trialRef.current && record(trialRef.current.tapAnswer(c, now()))} data-testid={`voice-lab-tap-${c}`}>
                Tap {c}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs opacity-70" data-testid="voice-lab-call-it-summary">
            {summary.correct} right, {summary.wrong} wrong, {summary.unclear} unclear, {summary.early} early, {summary.missed} missed.
            {summary.medianSpeechEstimatedMs != null ? ` Typical spoken answer ${summary.medianSpeechEstimatedMs} ms (speech-estimated, includes recognition delay).` : ''}
          </p>
        </section>
      ) : null}

      <section className="rounded-2xl border border-white/15 p-3 text-sm" aria-label="Pretend to speak">
        <h2 className="text-xs uppercase tracking-wide opacity-70">Pretend to say</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          {VOICE_COMMANDS.map(command => (
            <button key={command} type="button" className={smallButton} onClick={() => adapter.say(command)} data-testid={`voice-lab-say-${command}`}>
              “{VOICE_COMMAND_LABELS[command]}”
            </button>
          ))}
          {CALL_IT_CUES.map(c => (
            <button key={c} type="button" className={smallButton} onClick={() => adapter.say(c)} data-testid={`voice-lab-say-${c}`}>
              “{c}”
            </button>
          ))}
        </div>
        <form
          className="mt-2 flex gap-2"
          onSubmit={e => {
            e.preventDefault();
            adapter.say(typed);
            setTyped('');
          }}
        >
          <input
            className="flex-1 rounded-xl bg-black/40 p-2"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            placeholder="Type a phrase, like stop the drill"
            aria-label="Phrase heard"
            data-testid="voice-lab-typed"
          />
          <button type="submit" className={smallButton}>
            Hear it
          </button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={smallButton} onClick={() => adapter.endByBrowser()} data-testid="voice-lab-browser-ends">
            Browser stops listening
          </button>
          <button type="button" className={smallButton} onClick={() => adapter.fail('audio-capture')} data-testid="voice-lab-mic-fails">
            Microphone fails
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-white/15 p-3 text-sm" aria-label="What happened">
        <h2 className="text-xs uppercase tracking-wide opacity-70">Heard</h2>
        <ul className="mt-2 space-y-1" data-testid="voice-lab-heard">
          {(voice.state?.heard ?? []).map((h, i) => (
            <li key={`${h.atMs}-${i}`}>
              “{h.text}”: {h.outcome.kind === 'command' ? `command ${h.outcome.command}` : `ignored (${h.outcome.reason.replace(/_/g, ' ')})`}
            </li>
          ))}
        </ul>
        <h2 className="mt-3 text-xs uppercase tracking-wide opacity-70">Commands run</h2>
        <ul className="mt-2 space-y-1" data-testid="voice-lab-intents">
          {intents.map((intent, i) => (
            <li key={`${intent.atMs}-${i}`}>
              {VOICE_COMMAND_LABELS[intent.command]} by {intent.source}
              {intent.handling === 'countdown' ? ' (after countdown)' : intent.handling === 'confirm_by_tap' ? ' (confirmed by tap)' : ''}
            </li>
          ))}
        </ul>
      </section>
      <LoudnessLabPanel />
    </main>
  );
};
