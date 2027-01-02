import { useMemo, useState } from 'react';
import { SPORT_ORDER, sportConfigs, type SportType } from '../config/sports';
import { useTheme } from '../context/ThemeContext';
import type { BodyControlSettings } from '../types/game';
import { bodyModeAccess } from '../utils/ageGate';
import { BodyControlPanel } from './BodyControlPanel';
import { BodySwipeSession } from './BodySwipeSession';
import { SportVisionPlay } from './SportVisionPlay';
import { VISION_DRILLS, VISION_DRILL_BY_ID, VISION_LEVEL_HELP, VISION_LEVEL_NAMES, drillSupportsInput } from '../vision/drills';
import { buildVisionSet, programDrills } from '../vision/scenarios';
import { getSportVisionProfile, scenarioNames } from '../vision/sportProfiles';
import { loadVisionBest, recordVisionSet, summarizeVision, visionBestKey } from '../vision/summary';
import type { TrialOutcome, VisionInput, VisionLevel, VisionProgramId, VisionTrial } from '../vision/types';

interface SportVisionScreenProps {
  selectedSport: SportType;
  onSportChange: (sport: SportType) => void;
  /** Present only when body modes are switched on. */
  bodyControl?: BodyControlSettings;
  onBodyControlChange?: (settings: BodyControlSettings) => void;
  onBack: () => void;
}

type Stage = 'setup' | 'play' | 'summary';

const LEVELS: VisionLevel[] = [1, 2, 3];

export const SPORT_VISION_PRIVACY =
  'Nothing is recorded or uploaded. Results stay on this device. With the camera, each frame is read for body points and dropped.';

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/**
 * Sport Vision (beta): sport ball flights for eye warm-ups. Pick a sport, a
 * drill or the sport's warm-up circuit, and a level, then play with taps or,
 * for adults with body modes on, with body moves read by the camera.
 */
export const SportVisionScreen = ({
  selectedSport,
  onSportChange,
  bodyControl,
  onBodyControlChange,
  onBack,
}: SportVisionScreenProps) => {
  const { theme } = useTheme();
  const [program, setProgram] = useState<VisionProgramId>('warmup');
  const [level, setLevel] = useState<VisionLevel>(1);
  const [stage, setStage] = useState<Stage>('setup');
  const [seed, setSeed] = useState(newSeed);
  const [outcomes, setOutcomes] = useState<readonly TrialOutcome[]>([]);
  const [result, setResult] = useState<{ best: number; isNewBest: boolean } | null>(null);

  const cameraAllowed = !!bodyControl && bodyModeAccess(bodyControl.ageGroup).allowed;
  const wantsCamera = cameraAllowed && bodyControl?.inputMethod === 'body';
  const input: VisionInput = wantsCamera && (program === 'warmup' || drillSupportsInput(program, 'body')) ? 'body' : 'touch';
  const profile = getSportVisionProfile(selectedSport);
  const drills = programDrills(selectedSport, program, input);
  const bestKey = visionBestKey(selectedSport, program, input, level);
  const best = stage === 'setup' ? loadVisionBest(bestKey) : null;

  const trials: VisionTrial[] = useMemo(
    () => buildVisionSet({ sport: selectedSport, program, input, level, seed }),
    [input, level, program, seed, selectedSport],
  );

  const panelStyle = {
    color: theme.textColor,
    backgroundColor: 'rgba(10, 4, 1, 0.82)',
    border: `1px solid ${theme.textColor}2d`,
  };
  const optionStyle = (active: boolean, disabled = false) => ({
    color: theme.textColor,
    opacity: disabled ? 0.45 : 1,
    backgroundColor: active ? `${theme.targetColor}22` : 'rgba(10, 4, 1, 0.76)',
    border: `1px solid ${active ? `${theme.targetColor}bb` : `${theme.textColor}2d`}`,
  });
  const labelStyle = { color: theme.textColor, opacity: 0.65 };

  const start = () => {
    setSeed(newSeed());
    setOutcomes([]);
    setResult(null);
    setStage('play');
  };

  const finish = (done: readonly TrialOutcome[]) => {
    setOutcomes(done);
    const summary = summarizeVision(done);
    const saved = recordVisionSet(bestKey, summary.percent);
    setResult({ best: saved.best.bestPercent, isNewBest: saved.isNewBest });
    setStage('summary');
  };

  const backToSetup = () => setStage('setup');

  const summaryCard = (
    <SportVisionSummaryCard
      outcomes={outcomes}
      best={result?.best ?? null}
      isNewBest={result?.isNewBest ?? false}
      onPlayAgain={start}
      onChange={backToSetup}
    />
  );

  if (stage === 'play' && input === 'body') {
    const intro = [
      'For players 18 or over. Clear a safe space around you first. You will move fast.',
      'Prop the phone up at about chest height in good light, then stand 2 to 3 metres (7 to 10 feet) back. Your shoulders and hips need to be in the picture.',
      'Stand in the middle and hold still for a moment while it reads your stance. If you step nearer or farther, it reads your stance again.',
      `Your moves: a big lean or a full step left or right, a real jump (${profile.moves.up.toLowerCase()}) and a deep squat (${profile.moves.down.toLowerCase()}). Small shifts are not read.`,
      'After each move, come back to the middle. The camera reads the next move only from the middle.',
      'Wait for the ball to leave before you move. A move before that is not counted, and the screen tells you so.',
      'First you check each move once, so you can see the camera reads you. Then the set starts.',
      'Camera timing is an estimate and is kept apart from touch results.',
      SPORT_VISION_PRIVACY,
    ];    return (
      <BodySwipeSession
        sensitivity={bodyControl?.sensitivity ?? 'medium'}
        gameProps={{ selectedSport, onGameOver: () => {}, onMainMenu: backToSetup }}
        customScreen={{
          name: 'Sport Vision',
          intro,
          render: api => (
              <SportVisionPlay
                key={seed}
                trials={trials}
                input="body"
                sport={selectedSport}
                subscribeFrames={api.subscribeFrames}
                onRecalibrate={api.onRecalibrate}
                onLargePreview={api.setLargePreview}
                onExit={api.onExit}
                onFinished={done => {
                  api.onFinished();
                  finish(done);
                }}
              />
            ),
        }}
      />
    );
  }

  if (stage === 'play') {
    return (
      <SportVisionPlay key={seed} trials={trials} input="touch" sport={selectedSport} onFinished={finish} onExit={backToSetup} />
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-xl px-4 pb-16 pt-6" style={{ color: theme.textColor }} data-testid="sport-vision-screen">
      <button type="button" onClick={onBack} className="ui-secondary-button min-h-11 rounded-xl px-4 text-sm">
        Back
      </button>
      <h1 className="mt-4 text-2xl font-bold">Sport Vision (beta)</h1>
      <p className="mt-1 text-sm" style={{ opacity: 0.8 }}>
        Warm up your eyes on the balls of your sport: coming at you from far away, rising and dropping, bending late,
        vanishing mid-flight. Each drill trains one skill that sports vision coaches work on.
      </p>

      {stage === 'summary' && <div className="mt-4">{summaryCard}</div>}

      <section className="mt-5">
        <p className="text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
          Sport
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Sport">
          {SPORT_ORDER.map(sport => (
            <button
              key={sport}
              type="button"
              role="radio"
              aria-checked={selectedSport === sport}
              onClick={() => onSportChange(sport)}
              className="min-h-11 rounded-xl px-2 text-sm"
              style={optionStyle(selectedSport === sport)}
            >
              {sportConfigs[sport].displayName}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-5">
        <p className="text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
          Drill
        </p>
        <div className="mt-2 grid gap-2" role="radiogroup" aria-label="Drill">
          <button
            type="button"
            role="radio"
            aria-checked={program === 'warmup'}
            onClick={() => setProgram('warmup')}
            className="rounded-xl px-3 py-2 text-left text-sm"
            style={optionStyle(program === 'warmup')}
          >
            <span className="font-semibold">{sportConfigs[selectedSport].displayName} eye warm-up</span>
            <span className="block text-xs" style={{ opacity: 0.75 }}>
              {programDrills(selectedSport, 'warmup', input)
                .map(drill => VISION_DRILL_BY_ID[drill].name)
                .join(', ')}
            </span>
          </button>
          {VISION_DRILLS.map(drill => {
            const disabled = wantsCamera && !drillSupportsInput(drill.id, 'body');
            return (
              <button
                key={drill.id}
                type="button"
                role="radio"
                aria-checked={program === drill.id}
                aria-disabled={disabled}
                onClick={() => setProgram(drill.id)}
                className="rounded-xl px-3 py-2 text-left text-sm"
                style={optionStyle(program === drill.id, disabled)}
              >
                <span className="font-semibold">{drill.name}</span>
                <span className="block text-xs" style={{ opacity: 0.75 }}>
                  {drill.skill}
                  {disabled ? ' · touch only' : ''}
                </span>
              </button>
            );
          })}
        </div>
        {program !== 'warmup' && (
          <div className="mt-3 rounded-xl p-3 text-sm" style={panelStyle} data-testid="sport-vision-drill-detail">
            <p>{VISION_DRILL_BY_ID[program].why}</p>
            <p className="mt-2" style={{ opacity: 0.85 }}>
              {input === 'body' ? VISION_DRILL_BY_ID[program].bodyHowTo : VISION_DRILL_BY_ID[program].touchHowTo}
            </p>
            <p className="mt-2 text-xs" style={{ opacity: 0.7 }}>
              {sportConfigs[selectedSport].displayName}: {scenarioNames(selectedSport, program).join(', ')}
            </p>
            {wantsCamera && input === 'touch' && (
              <p className="mt-2 text-xs" style={{ opacity: 0.7 }}>
                This drill is touch only, so it plays with taps.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="mt-5">
        <p className="text-[10px] uppercase tracking-[0.16em]" style={labelStyle}>
          Level
        </p>
        <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Level">
          {LEVELS.map(value => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={level === value}
              onClick={() => setLevel(value)}
              className="min-h-11 rounded-xl px-2 text-sm"
              style={optionStyle(level === value)}
            >
              {VISION_LEVEL_NAMES[value]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs" style={{ opacity: 0.7 }}>
          {VISION_LEVEL_HELP[level]}
        </p>
      </section>

      {bodyControl && onBodyControlChange && (
        <section className="mt-5">
          <BodyControlPanel
            settings={bodyControl}
            onChange={onBodyControlChange}
            note="Body play reads your moves with the camera: lean left or right, jump, squat. Adults only."
          />
        </section>
      )}

      <section className="mt-6">
        <button
          type="button"
          onClick={start}
          disabled={drills.length === 0}
          className="min-h-12 w-full rounded-xl px-4 text-base font-semibold"
          style={optionStyle(true)}
          data-testid="sport-vision-start"
        >
          Start {input === 'body' ? 'with the camera' : 'with taps'} · {trials.length} balls
        </button>
        {best && (
          <p className="mt-2 text-center text-xs" style={{ opacity: 0.7 }}>
            Your best here: {best.bestPercent}%
          </p>
        )}
        <p className="mt-3 text-xs" style={{ opacity: 0.65 }}>
          {SPORT_VISION_PRIVACY} These are warm-up drills, not an eye test.
        </p>
      </section>
    </main>
  );
};

interface SportVisionSummaryCardProps {
  outcomes: readonly TrialOutcome[];
  best: number | null;
  isNewBest: boolean;
  onPlayAgain: () => void;
  onChange: () => void;
}

export const SportVisionSummaryCard = ({ outcomes, best, isNewBest, onPlayAgain, onChange }: SportVisionSummaryCardProps) => {
  const { theme } = useTheme();
  const summary = summarizeVision(outcomes);
  const panelStyle = {
    color: theme.textColor,
    backgroundColor: 'rgba(10, 4, 1, 0.86)',
    border: `1px solid ${theme.targetColor}66`,
  };
  const buttonStyle = {
    color: theme.textColor,
    backgroundColor: `${theme.targetColor}22`,
    border: `1px solid ${theme.targetColor}bb`,
  };
  return (
    <div className="rounded-2xl p-4" style={panelStyle} data-testid="sport-vision-summary">
      <p className="text-3xl font-bold">{summary.percent}%</p>
      <p className="mt-1 text-sm">{summary.headline}</p>
      {best !== null && (
        <p className="mt-1 text-xs" style={{ opacity: 0.75 }}>
          {isNewBest ? 'New best on this device.' : `Best on this device: ${best}%`}
        </p>
      )}
      <ul className="mt-3 space-y-1 text-sm">
        {summary.byDrill.map(drill => (
          <li key={drill.drill} className="flex justify-between gap-2">
            <span>{drill.name}</span>
            <span>{drill.percent}%</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onPlayAgain} className="min-h-11 rounded-xl px-3 text-sm" style={buttonStyle}>
          Play again
        </button>
        <button type="button" onClick={onChange} className="min-h-11 rounded-xl px-3 text-sm" style={{ ...buttonStyle, backgroundColor: 'transparent' }}>
          Change drill
        </button>
      </div>
    </div>
  );
};
