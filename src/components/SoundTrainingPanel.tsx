import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';
import { CrowdNoiseLevel, CueStyle, SoundTrainingSettings } from '../types/game';
import {
  SOUND_TRAINING_LABELS,
  previewDirectionCues,
  primeSoundCues,
  setSoundCuesMuted,
} from '../utils/soundCues';

interface SoundTrainingPanelProps {
  settings: SoundTrainingSettings;
  onChange: (settings: SoundTrainingSettings) => void;
}

const CUE_STYLE_ORDER: CueStyle[] = ['visual', 'soundAndVisual', 'soundOnly'];
const CROWD_ORDER: CrowdNoiseLevel[] = ['off', 'light', 'loud'];

const CUE_STYLE_HINTS: Record<CueStyle, string> = {
  visual: 'Cues show on screen, as today.',
  soundAndVisual: 'Every cue also plays a sound, so you can react from farther away.',
  soundOnly:
    'Swipe Strike calls the direction by sound only. Other modes play a sound with each cue.',
};

export const SoundTrainingPanel = ({ settings, onChange }: SoundTrainingPanelProps) => {
  const { theme } = useTheme();
  const cancelPreviewRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelPreviewRef.current?.(), []);

  const optionStyle = (isActive: boolean) => ({
    color: theme.textColor,
    backgroundColor: isActive ? `${theme.targetColor}22` : 'rgba(2, 8, 12, 0.76)',
    border: `1px solid ${isActive ? `${theme.targetColor}bb` : `${theme.textColor}2d`}`,
  });

  const handlePreview = () => {
    cancelPreviewRef.current?.();
    primeSoundCues();
    // The preview is something the player asked to hear, so it plays even if game sound is muted.
    setSoundCuesMuted(false);
    cancelPreviewRef.current = previewDirectionCues();
  };

  return (
    <div className="mt-3" data-testid="sound-training-panel">
      <p className="text-[10px] uppercase tracking-[0.16em]" style={{ color: theme.textColor, opacity: 0.65 }}>
        Sound cues
      </p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Sound cues">
        {CUE_STYLE_ORDER.map(style => {
          const isActive = settings.cueStyle === style;
          return (
            <button
              key={style}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange({ ...settings, cueStyle: style })}
              className="rounded-xl px-3 py-2 text-sm text-left"
              style={optionStyle(isActive)}
            >
              {SOUND_TRAINING_LABELS.cueStyle[style]}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-[11px]" style={{ color: theme.textColor, opacity: 0.65 }}>
        {CUE_STYLE_HINTS[settings.cueStyle]}
      </p>
      {settings.cueStyle === 'soundOnly' && (
        <button
          type="button"
          onClick={handlePreview}
          className="mt-2 w-full rounded-xl px-3 py-2 text-sm text-left"
          style={optionStyle(false)}
        >
          Hear the calls: left, right, up, down
        </button>
      )}

      <p
        className="mt-3 text-[10px] uppercase tracking-[0.16em]"
        style={{ color: theme.textColor, opacity: 0.65 }}
      >
        Crowd noise
      </p>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Crowd noise">
        {CROWD_ORDER.map(level => {
          const isActive = settings.crowdNoise === level;
          return (
            <button
              key={level}
              type="button"
              aria-pressed={isActive}
              onClick={() => onChange({ ...settings, crowdNoise: level })}
              className="rounded-xl px-3 py-2 text-sm text-left"
              style={optionStyle(isActive)}
            >
              {SOUND_TRAINING_LABELS.crowdNoise[level]}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-[11px]" style={{ color: theme.textColor, opacity: 0.65 }}>
        Plays a crowd under the round to train focus through noise. Calm Focus and bedtime sessions stay quiet.
      </p>
    </div>
  );
};
