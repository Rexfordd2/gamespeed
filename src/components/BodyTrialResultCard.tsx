import { useTheme } from '../context/ThemeContext';
import type { GameResult } from '../types/game';
import {
  BODY_TRIAL_DISCLAIMER,
  BODY_TRIAL_MEASUREMENT_LABEL,
  BODY_TRIAL_MEASUREMENT_SOURCE,
  bodyBestGroupKey,
  bodyBestGroupLabel,
} from '../input/bodyReactionTrials';

const ms = (value: number | null | undefined) => (typeof value === 'number' ? `${value} ms` : '—');

/** The Body Reaction Benchmark result: every count, labelled as a camera estimate. */
export const BodyTrialResultCard = ({ result }: { result: GameResult }) => {
  const { theme } = useTheme();
  const trial = result.bodyTrial;
  if (!trial || result.inputMethod !== 'body') return null;
  const group = bodyBestGroupLabel(
    bodyBestGroupKey({ mode: result.mode, meta: { cueStyle: result.cueStyle, bodyTrial: trial } }),
  );
  const rows: Array<[string, string]> = [
    ['Valid rounds', `${trial.valid} of ${trial.trials}`],
    ['Invalid rounds', String(trial.invalid)],
    ['Median', ms(result.medianReactionTimeMs)],
    ['Best valid', ms(trial.bestMs)],
    ['Consistency', typeof trial.consistencyMs === 'number' ? `± ${trial.consistencyMs} ms` : '—'],
    ['False starts', String(trial.falseStarts)],
    ...(trial.kind === 'choice'
      ? ([['Direction accuracy', typeof trial.directionAccuracyPct === 'number' ? `${trial.directionAccuracyPct}%` : '—']] as Array<[string, string]>)
      : []),
    ['Tracking interruptions', String(trial.trackingInterruptions)],
    ...(trial.missed > 0 ? ([['Missed', String(trial.missed)]] as Array<[string, string]>) : []),
    ...(trial.lowConfidence > 0 ? ([['Unclear moves', String(trial.lowConfidence)]] as Array<[string, string]>) : []),
  ];
  return (
    <section
      className="mb-3 w-full rounded-3xl p-4 sm:p-6"
      style={{ background: 'rgba(16, 6, 3,0.88)', border: `1px solid ${theme.targetColor}4c`, color: theme.textColor }}
      data-testid="body-trial-result"
    >
      <p className="text-[11px] uppercase tracking-[0.18em]" style={{ color: theme.targetColor }}>
        {BODY_TRIAL_MEASUREMENT_LABEL}
      </p>
      <p className="mt-1 text-sm font-semibold">{group}</p>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="opacity-70">{label}</dt>
            <dd className="text-right font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs opacity-70">Measured by: {BODY_TRIAL_MEASUREMENT_SOURCE}.</p>
      <p className="mt-1 text-xs opacity-70">{BODY_TRIAL_DISCLAIMER}</p>
    </section>
  );
};
