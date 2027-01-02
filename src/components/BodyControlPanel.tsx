import { useTheme } from '../context/ThemeContext';
import type { AgeGroup, BodyControlSettings, InputMethod } from '../types/game';
import { AGE_GROUP_LABELS, bodyModeAccess, canChooseAgeGroup } from '../utils/ageGate';

interface BodyControlPanelProps {
  settings: BodyControlSettings;
  onChange: (settings: BodyControlSettings) => void;
  /** Replaces the line that says where camera control works. */
  note?: string;
}

const AGE_ORDER: AgeGroup[] = ['under13', '13to17', '18plus'];
const SENSITIVITY_ORDER: BodyControlSettings['sensitivity'][] = ['low', 'medium', 'high'];
const INPUT_LABELS: Record<InputMethod, string> = {
  touch: 'Touch',
  body: 'Body (camera, beta)',
};

/**
 * Touch or body choice for Swipe Strike, Reaction Benchmark and Scan check
 * (Peripheral Pulse), with the age step that camera modes
 * need. Shown only when body modes are switched on.
 */
export const BodyControlPanel = ({ settings, onChange, note }: BodyControlPanelProps) => {
  const { theme } = useTheme();
  const access = bodyModeAccess(settings.ageGroup);

  const optionStyle = (isActive: boolean, disabled = false) => ({
    color: theme.textColor,
    opacity: disabled ? 0.5 : 1,
    backgroundColor: isActive ? `${theme.targetColor}22` : 'rgba(10, 4, 1, 0.76)',
    border: `1px solid ${isActive ? `${theme.targetColor}bb` : `${theme.textColor}2d`}`,
  });
  const labelStyle = { color: theme.textColor, opacity: 0.65 };

  const chooseInput = (inputMethod: InputMethod) => {
    if (inputMethod === 'body' && !access.allowed) return;
    onChange({ ...settings, inputMethod });
  };

  const chooseAge = (ageGroup: AgeGroup) => {
    if (!canChooseAgeGroup(settings.ageGroup, ageGroup)) return;
    const allowed = bodyModeAccess(ageGroup).allowed;
    onChange({ ...settings, ageGroup, inputMethod: allowed ? settings.inputMethod : 'touch' });
  };

  return (
    <div className="mt-3" data-testid="body-control-panel">
      <p className="text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
        Camera control
      </p>
      <p className="mt-1 text-xs" style={{ color: theme.textColor, opacity: 0.7 }}>
        {note ?? 'Works in Swipe Strike, Reaction Benchmark and Peripheral Pulse (as Scan check).'}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Camera control">
        {(['touch', 'body'] as InputMethod[]).map(method => {
          const isActive = settings.inputMethod === method;
          const disabled = method === 'body' && !access.allowed;
          return (
            <button
              key={method}
              type="button"
              aria-pressed={isActive}
              disabled={disabled}
              onClick={() => chooseInput(method)}
              className="rounded-xl px-3 py-2 text-sm text-left"
              style={optionStyle(isActive, disabled)}
            >
              {INPUT_LABELS[method]}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
        Your age group
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Your age group">
        {AGE_ORDER.map(group => {
          const isActive = settings.ageGroup === group;
          const locked = !canChooseAgeGroup(settings.ageGroup, group);
          return (
            <button
              key={group}
              type="button"
              aria-pressed={isActive}
              disabled={locked}
              onClick={() => chooseAge(group)}
              className="rounded-xl px-3 py-2 text-sm text-left"
              style={optionStyle(isActive, locked)}
            >
              {AGE_GROUP_LABELS[group]}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-[11px]" style={labelStyle}>
        {access.allowed
          ? 'Body control uses the front camera to read leans, jumps and squats. Nothing is recorded or uploaded.'
          : access.message}
      </p>

      {settings.inputMethod === 'body' && access.allowed && (
        <>
          <p className="mt-3 text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
            Body sensitivity
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Body sensitivity">
            {SENSITIVITY_ORDER.map(level => {
              const isActive = settings.sensitivity === level;
              return (
                <button
                  key={level}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onChange({ ...settings, sensitivity: level })}
                  className="rounded-xl px-3 py-2 text-sm text-left capitalize"
                  style={optionStyle(isActive)}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
