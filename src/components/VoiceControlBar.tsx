import {
  VOICE_COMMANDS,
  VOICE_COMMAND_LABELS,
  VOICE_STATUS_COPY,
  type VoiceCommand,
  type VoiceControllerState,
} from '../input/voiceControl';

const buttonClass = 'rounded-xl border border-white/20 px-3 py-2 text-sm disabled:opacity-50';

/**
 * Voice status plus a tap button for every command the screen allows (the
 * non-voice alternative), and the Confirm step for commands that end or throw
 * away a round. Confirm is a tap only.
 */
export const VoiceControlBar = ({
  state,
  effects,
  onActivate,
  onDeactivate,
  onTap,
  onConfirm,
  onDismiss,
}: {
  state: VoiceControllerState | null;
  effects?: Partial<Record<VoiceCommand, string>>;
  onActivate: (event: { isTrusted: boolean }) => void;
  onDeactivate: () => void;
  onTap: (command: VoiceCommand) => void;
  onConfirm: (event: { isTrusted: boolean }) => void;
  onDismiss: () => void;
}) => {
  if (!state) return null;
  const listening = state.status === 'listening';
  const canTurnOn = ['ready', 'permission_required', 'interrupted', 'stopped'].includes(state.status);
  const allowed = VOICE_COMMANDS.filter(command => state.policy[command]);
  const pending = state.pending;

  return (
    <section aria-label="Voice and button controls" className="rounded-2xl border border-white/15 p-3 text-sm" data-testid="voice-control-bar">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" aria-live="polite" data-testid="voice-status" data-status={state.status} data-reason={state.reason ?? ''}>
          {VOICE_STATUS_COPY[state.status]}
        </p>
        {listening ? (
          <button type="button" className={buttonClass} onClick={() => onDeactivate()} data-testid="voice-turn-off">
            Turn off voice
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass}
            disabled={!canTurnOn}
            onClick={event => onActivate({ isTrusted: event.isTrusted })}
            data-testid="voice-turn-on"
          >
            Turn on voice
          </button>
        )}
      </div>

      {pending ? (
        <div role="alertdialog" aria-label="Confirm command" className="mt-3 rounded-xl border border-red-400/50 p-3" data-testid="voice-confirm">
          <p>{effects?.[pending.command] ?? `${VOICE_COMMAND_LABELS[pending.command]} needs a tap to confirm.`}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={buttonClass} onClick={event => onConfirm({ isTrusted: event.isTrusted })} data-testid="voice-confirm-yes">
              Confirm {VOICE_COMMAND_LABELS[pending.command]}
            </button>
            <button type="button" className={buttonClass} onClick={() => onDismiss()} data-testid="voice-confirm-no">
              Keep going
            </button>
          </div>
        </div>
      ) : null}

      {allowed.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2" data-testid="voice-tap-buttons">
          {allowed.map(command => (
            <button key={command} type="button" className={buttonClass} onClick={() => onTap(command)} data-testid={`voice-tap-${command}`}>
              {VOICE_COMMAND_LABELS[command]}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
};
