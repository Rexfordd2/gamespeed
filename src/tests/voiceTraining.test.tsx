import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VOICE_COMMANDS,
  createMockVoiceAdapter,
  createVoiceController,
  type VoiceProbe,
} from '../input/voiceControl';
import {
  CALL_IT_RULES,
  GAMESPEED_NEVER_BY_VOICE,
  GAMESPEED_VOICE_EFFECTS,
  GAMESPEED_VOICE_POLICIES,
  callItAnswer,
  createCallItTrial,
  summarizeCallIt,
} from '../input/voiceTraining';
import { VoiceControlBar } from '../components/VoiceControlBar';
import { VoiceLab } from '../components/VoiceLab';
import { BODY_CONTROL_STORAGE_KEY } from '../utils/ageGate';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'tests' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });

describe('GameSpeed voice policies', () => {
  it('needs a tap to confirm anything that ends or throws away a running round', () => {
    expect(GAMESPEED_VOICE_POLICIES.training_running.stop).toBe('confirm_by_tap');
    expect(GAMESPEED_VOICE_POLICIES.training_running.cancel).toBe('confirm_by_tap');
    expect(GAMESPEED_VOICE_POLICIES.training_paused.stop).toBe('confirm_by_tap');
    expect(GAMESPEED_VOICE_POLICIES.training_paused.next).toBe('confirm_by_tap');
    expect(GAMESPEED_VOICE_POLICIES.call_it_running.stop).toBe('confirm_by_tap');
  });

  it('starts and resumes through a countdown, never instantly', () => {
    for (const policy of Object.values(GAMESPEED_VOICE_POLICIES)) {
      if (policy.start) expect(policy.start).toBe('countdown');
      if (policy.resume) expect(policy.resume).toBe('countdown');
    }
  });

  it('describes every confirmed command in plain words', () => {
    for (const [context, policy] of Object.entries(GAMESPEED_VOICE_POLICIES)) {
      for (const [command, handling] of Object.entries(policy)) {
        if (handling === 'confirm_by_tap') {
          expect(GAMESPEED_VOICE_EFFECTS[context as keyof typeof GAMESPEED_VOICE_EFFECTS]?.[command as 'stop']).toBeTruthy();
        }
      }
    }
  });

  it('has no voice command that saves, shares, deletes or submits', () => {
    for (const word of GAMESPEED_NEVER_BY_VOICE) {
      expect((VOICE_COMMANDS as readonly string[]).includes(word)).toBe(false);
    }
  });

  it('keeps Call It answers out of the command list while the drill runs', () => {
    const adapter = createMockVoiceAdapter({ probe: { status: 'ready', reason: null } });
    const controller = createVoiceController({ adapter, policy: GAMESPEED_VOICE_POLICIES.call_it_running });
    const intents: string[] = [];
    controller.onIntent(intent => intents.push(intent.command));
    return controller.probe().then(() => {
      controller.activate({ isTrusted: true });
      adapter.say('start');
      adapter.say('next');
      expect(intents).toEqual([]);
      adapter.say('pause');
      expect(intents).toEqual(['pause']);
      controller.dispose();
    });
  });
});

describe('Call It judge', () => {
  it('takes exact single words only', () => {
    expect(callItAnswer('left')).toBe('left');
    expect(callItAnswer('  Down ')).toBe('down');
    expect(callItAnswer('write')).toBeNull();
    expect(callItAnswer('left right')).toBeNull();
    expect(callItAnswer('')).toBeNull();
  });

  it('scores right, wrong, early, unclear and late answers', () => {
    const at = (cue: 'left' | 'right', ms: number, text: string) => createCallItTrial(cue, 1000).hear({ text, atMs: 1000 + ms });
    expect(at('left', 600, 'left')).toEqual({ kind: 'correct', cue: 'left', said: 'left', source: 'voice', elapsedMs: 600 });
    expect(at('left', 600, 'right')).toMatchObject({ kind: 'wrong', said: 'right' });
    expect(at('left', 50, 'left')).toMatchObject({ kind: 'early' });
    expect(at('left', 600, 'lift')).toMatchObject({ kind: 'unclear', heard: 'lift' });
    expect(at('right', CALL_IT_RULES.responseWindowMs + 1, 'right')).toEqual({ kind: 'missed', cue: 'right' });
  });

  it('counts only the first answer after a cue and ignores phrases from before it', () => {
    const trial = createCallItTrial('up', 1000);
    expect(trial.hear({ text: 'up', atMs: 900 })).toBeNull();
    expect(trial.hear({ text: 'down', atMs: 1500 })).toMatchObject({ kind: 'wrong' });
    expect(trial.hear({ text: 'up', atMs: 1600 })).toBeNull();
    expect(trial.outcome).toMatchObject({ kind: 'wrong', said: 'down' });
  });

  it('marks a cue with no answer as missed when the window ends', () => {
    const trial = createCallItTrial('down', 0);
    expect(trial.expire(CALL_IT_RULES.responseWindowMs)).toBeNull();
    expect(trial.expire(CALL_IT_RULES.responseWindowMs + 1)).toEqual({ kind: 'missed', cue: 'down' });
    expect(trial.hear({ text: 'down', atMs: CALL_IT_RULES.responseWindowMs + 2 })).toBeNull();
  });

  it('accepts a tap answer as the non-voice alternative', () => {
    expect(createCallItTrial('left', 0).tapAnswer('left', 400)).toMatchObject({ kind: 'correct', source: 'tap', elapsedMs: 400 });
  });

  it('labels the summary speech-estimated and keeps tap answers out of the time', () => {
    const outcomes = [400, 500, 600].map(ms => createCallItTrial('left', 0).hear({ text: 'left', atMs: ms })!);
    outcomes.push(createCallItTrial('left', 0).tapAnswer('left', 100)!);
    outcomes.push(createCallItTrial('left', 0).expire(9999)!);
    const summary = summarizeCallIt(outcomes);
    expect(summary).toMatchObject({ label: 'speech-estimated', correct: 4, missed: 1, medianSpeechEstimatedMs: 500 });
    expect(summarizeCallIt(outcomes.slice(0, 2)).medianSpeechEstimatedMs).toBeNull();
  });
});

describe('microphone stays off', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps microphone=() on Vercel', () => {
    expect(read('vercel.json')).toContain('microphone=()');
  });

  it('has no audio capture and no recognizer outside the browser adapter', () => {
    for (const file of sourceFiles(resolve(process.cwd(), 'src'))) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/audio:\s*true/);
      if (!file.endsWith('voiceBrowserAdapter.ts')) {
        expect(text, file).not.toMatch(/new\s+\(?\s*\w*SpeechRecognition/);
        expect(text, file).not.toMatch(/createLocalSpeechAdapter\(\{[^}]*approved:/);
      }
    }
    expect(read('src/input/voiceControl.ts')).toMatch(/LIVE_MICROPHONE_APPROVED: boolean = false/);
  });

  it('keeps both voice switches off by default', async () => {
    const load = async () => {
      vi.resetModules();
      return import('../config/featureFlags');
    };
    expect((await load()).voiceLabEnabled()).toBe(false);
    expect((await load()).voiceCommandsEnabled()).toBe(false);
    vi.stubEnv('VITE_ENABLE_VOICE_LAB', 'true');
    expect((await load()).voiceLabEnabled()).toBe(true);
  });
});

describe('VoiceControlBar', () => {
  const setup = async (probe: VoiceProbe = { status: 'unsupported', reason: 'no_local_recognition' }) => {
    const adapter = createMockVoiceAdapter({ probe });
    const controller = createVoiceController({ adapter, policy: GAMESPEED_VOICE_POLICIES.training_running });
    await controller.probe();
    return { adapter, controller };
  };

  it('offers tap buttons when voice is unsupported', async () => {
    const { controller } = await setup();
    const tapped: string[] = [];
    render(
      <VoiceControlBar
        state={controller.state()}
        onActivate={controller.activate}
        onDeactivate={controller.deactivate}
        onTap={command => tapped.push(command)}
        onConfirm={controller.confirm}
        onDismiss={controller.dismissConfirmation}
      />,
    );
    expect(screen.getByTestId('voice-status').dataset.status).toBe('unsupported');
    expect((screen.getByTestId('voice-turn-on') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('voice-tap-pause'));
    expect(tapped).toEqual(['pause']);
  });

  it('a scripted click cannot confirm a spoken stop', async () => {
    const { adapter, controller } = await setup({ status: 'ready', reason: null });
    const intents: string[] = [];
    controller.onIntent(intent => intents.push(intent.command));
    controller.activate({ isTrusted: true });
    adapter.say('stop');
    render(
      <VoiceControlBar
        state={controller.state()}
        onActivate={controller.activate}
        onDeactivate={controller.deactivate}
        onTap={controller.tap}
        onConfirm={controller.confirm}
        onDismiss={controller.dismissConfirmation}
      />,
    );
    expect(screen.getByTestId('voice-confirm')).toBeTruthy();
    fireEvent.click(screen.getByTestId('voice-confirm-yes'));
    expect(intents).toEqual([]);
    controller.dispose();
  });
});

describe('Voice lab', () => {
  beforeEach(() => localStorage.removeItem(BODY_CONTROL_STORAGE_KEY));

  it('is closed to players who have not picked 18 or over', () => {
    render(<VoiceLab />);
    expect(screen.getByTestId('voice-lab-blocked')).toBeTruthy();
  });

  it('runs on the mock adapter for adults and never touches the microphone', async () => {
    localStorage.setItem(BODY_CONTROL_STORAGE_KEY, JSON.stringify({ ageGroup: '18plus', inputMethod: 'touch', sensitivity: 'medium' }));
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
    render(<VoiceLab />);
    expect(screen.getByTestId('voice-lab')).toBeTruthy();
    await act(async () => {});
    expect(screen.getByTestId('voice-status').dataset.status).toBe('permission_required');
    fireEvent.change(screen.getByTestId('voice-lab-context'), { target: { value: 'call_it_running' } });
    fireEvent.click(screen.getByTestId('voice-lab-show-cue'));
    const cue = screen.getByTestId('voice-lab-cue').textContent!.toLowerCase() as 'left';
    fireEvent.click(screen.getByTestId(`voice-lab-tap-${cue}`));
    expect(screen.getByTestId('voice-lab-call-it-summary').textContent).toContain('1 right');
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
