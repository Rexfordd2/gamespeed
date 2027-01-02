import { CueIntensity, GameModeType, GameStats, SessionOptions, FirstRunSelection } from '../../types/game';
import { getAnimalInstinct } from '../../config/animalInstincts';
import {
  getDailyStreak,
  getInstinctTierFromUnlocks,
  getLatestGameSpeedScore,
  getModeLabel,
  getStrongestPersonalBest,
  getTodaysInstinct,
  getWeeklyChallenge,
} from '../../utils/progression';
import { JungleButton } from '../JungleButton';
import { PrimalSigil } from './PrimalSigil';
import { PredatorEyes } from './PredatorEyes';

interface HuntHubProps {
  stats: GameStats;
  playerName: string;
  cueIntensity: CueIntensity;
  hapticsEnabled: boolean;
  isNightGuardrailActive: boolean;
  onStart: (mode: GameModeType, firstRunSelection?: FirstRunSelection, options?: SessionOptions) => void;
  onOpenRunway: () => void;
  onOpenCoachMode: () => void;
  onViewStats: () => void;
  onOpenSportVision?: () => void;
  onBrowseInstincts: () => void;
  nowTs?: number;
}

const STREAK_MARKS = 7;

const greetingFor = (ts: number) => {
  const hour = new Date(ts).getHours();
  if (hour < 5 || hour >= 21) return 'Night hunt';
  if (hour < 12) return 'Morning hunt';
  if (hour < 17) return 'Afternoon hunt';
  return 'Evening hunt';
};

/**
 * Returning players' home: one clear next play at the top (today's instinct), the
 * streak and best marks beside it, and the other tools one tap away. It reuses the
 * existing progression math, so nothing here invents a number.
 */
export const HuntHub = ({
  stats,
  playerName,
  cueIntensity,
  hapticsEnabled,
  isNightGuardrailActive,
  onStart,
  onOpenRunway,
  onOpenCoachMode,
  onViewStats,
  onOpenSportVision,
  onBrowseInstincts,
  nowTs = Date.now(),
}: HuntHubProps) => {
  const todays = getTodaysInstinct(stats);
  const mode: GameModeType = todays?.mode ?? 'quickTap';
  const instinct = getAnimalInstinct(mode);
  const streak = getDailyStreak(stats, nowTs);
  const weekly = getWeeklyChallenge(stats, nowTs);
  const score = getLatestGameSpeedScore(stats);
  const best = getStrongestPersonalBest(stats);
  const tier = getInstinctTierFromUnlocks(stats);
  const weeklyPct = Math.min(100, Math.round((weekly.roundsDone / Math.max(1, weekly.roundsTarget)) * 100));
  const reason = todays
    ? `Your weakest tracked instinct right now. ${todays.reason}`
    : 'Strike first. A quick round wakes up your reaction before anything harder.';

  const trails: Array<{ id: string; label: string; hint: string; onClick: () => void; testId?: string }> = [
    { id: 'runway', label: 'Runway', hint: 'Pre-game warm-up', onClick: onOpenRunway },
    ...(onOpenSportVision
      ? [{ id: 'vision', label: 'Sport Vision', hint: 'Ball-reading drills', onClick: onOpenSportVision, testId: 'hub-open-sport-vision' }]
      : []),
    { id: 'coach', label: 'Coach', hint: 'Your athlete board', onClick: onOpenCoachMode },
    { id: 'stats', label: 'My marks', hint: 'Compare your score', onClick: onViewStats },
  ];

  return (
    <section aria-labelledby="hunt-hub-title" className="primal-panel primal-rise p-4 sm:p-7" data-testid="hunt-hub">
      <div className="primal-claws" aria-hidden="true" />
      <div className="relative flex items-center justify-between gap-3">
        <p className="primal-eyebrow">{greetingFor(nowTs)}</p>
        <div className="flex items-center gap-2">
          <span
            className="rounded-full border px-2.5 py-0.5 font-display text-xs font-bold uppercase tracking-[0.18em]"
            style={{ borderColor: 'rgba(255,177,59,0.45)', color: '#FFB13B' }}
            data-testid="hunt-rank"
            title="Your rank grows as more instincts unlock"
          >
            Rank · {tier}
          </span>
          <PredatorEyes size={12} blinkSeconds={6} style={{ position: 'relative' }} />
        </div>
      </div>
      <h2
        id="hunt-hub-title"
        className="primal-title relative mt-2 font-display text-4xl font-black italic uppercase leading-[0.9] sm:text-6xl"
      >
        The hunt is on, {playerName}
      </h2>

      {isNightGuardrailActive ? (
        <p className="relative mt-3 max-w-xl text-sm text-[color:var(--gs-bone)] opacity-85 sm:text-base">
          It&apos;s your bedtime window, so the hunt rests tonight. The calm session below keeps things low.
        </p>
      ) : (
        <div className="relative mt-5 grid gap-4 md:grid-cols-[1.4fr_1fr]">
          <div
            className="flex items-center gap-4 rounded-2xl p-4"
            style={{ background: 'rgba(8, 4, 2, 0.72)', border: '1px solid rgba(255, 177, 59, 0.35)' }}
          >
            <PrimalSigil mode={mode} size={76} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--gs-fang)]">
                Today&apos;s instinct · {instinct.animal}
              </p>
              <p className="font-display text-2xl font-extrabold uppercase leading-tight text-[color:var(--gs-bone)] sm:text-3xl">
                {instinct.experienceName}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[color:var(--gs-bone)] opacity-75 sm:text-sm">{reason}</p>
              <JungleButton
                onClick={() => onStart(mode, undefined, { cueIntensity, hapticsEnabled })}
                className="mt-3 w-full font-display text-lg font-black uppercase tracking-[0.14em] sm:w-auto"
              >
                Hunt now
              </JungleButton>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="col-span-2 rounded-2xl p-3.5" style={{ background: 'rgba(8, 4, 2, 0.72)', border: '1px solid rgba(242, 232, 213, 0.14)' }}>
              <div className="flex items-baseline justify-between">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--gs-bone)] opacity-65">Hunt streak</p>
                <p className="font-display text-2xl font-black tabular-nums text-[color:var(--gs-fang)]">
                  <span className={streak > 0 ? 'hunt-heartbeat inline-block' : 'inline-block'}>{streak}</span>
                  <span className="ml-1 text-xs font-semibold opacity-70">{streak === 1 ? 'day' : 'days'}</span>
                </p>
              </div>
              <div className="mt-2 flex gap-1.5" aria-hidden="true">
                {Array.from({ length: STREAK_MARKS }, (_, index) => (
                  <span key={index} className="hunt-streak-mark" data-on={index < Math.min(streak, STREAK_MARKS) ? 'true' : 'false'} />
                ))}
              </div>
            </div>
            <div className="rounded-2xl p-3.5" style={{ background: 'rgba(8, 4, 2, 0.72)', border: '1px solid rgba(242, 232, 213, 0.14)' }}>
              <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--gs-bone)] opacity-65">Last score</p>
              <p className="mt-1 font-display text-3xl font-black tabular-nums text-[color:var(--gs-bone)]">{score ?? '—'}</p>
            </div>
            <div className="rounded-2xl p-3.5" style={{ background: 'rgba(8, 4, 2, 0.72)', border: '1px solid rgba(242, 232, 213, 0.14)' }}>
              <p className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--gs-bone)] opacity-65">Best mark</p>
              <p className="mt-1 text-sm font-semibold leading-snug text-[color:var(--gs-bone)]">
                {best ? `${getModeLabel(best.mode)} · ${best.accuracy}%` : '—'}
              </p>
            </div>
            <div className="col-span-2 rounded-2xl p-3.5" style={{ background: 'rgba(8, 4, 2, 0.72)', border: '1px solid rgba(242, 232, 213, 0.14)' }}>
              <div className="flex items-baseline justify-between text-[color:var(--gs-bone)]">
                <p className="text-[10px] uppercase tracking-[0.18em] opacity-65">This week&apos;s pack challenge</p>
                <p className="text-xs font-semibold tabular-nums">
                  {weekly.roundsDone}/{weekly.roundsTarget} rounds
                </p>
              </div>
              <div
                className="hunt-progress mt-2"
                role="progressbar"
                aria-label="Weekly rounds"
                aria-valuemin={0}
                aria-valuemax={weekly.roundsTarget}
                aria-valuenow={Math.min(weekly.roundsDone, weekly.roundsTarget)}
              >
                <span style={{ width: `${weeklyPct}%` }} />
              </div>
            </div>
          </div>
        </div>
      )}

      <nav aria-label="More ways to train" className="relative mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {trails.map(trail => (
          <button
            key={trail.id}
            type="button"
            onClick={trail.onClick}
            data-testid={trail.testId}
            className="primal-tile rounded-2xl px-3.5 py-3 text-left"
            style={{ background: 'rgba(8, 4, 2, 0.6)', border: '1px solid rgba(255, 177, 59, 0.22)' }}
          >
            <span className="block font-display text-base font-extrabold uppercase tracking-[0.06em] text-[color:var(--gs-bone)]">
              {trail.label}
            </span>
            <span className="block text-[11px] text-[color:var(--gs-bone)] opacity-65">{trail.hint}</span>
          </button>
        ))}
      </nav>

      <button
        type="button"
        onClick={onBrowseInstincts}
        className="relative mt-3 text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--gs-fang)] underline-offset-4 hover:underline"
      >
        See every instinct
      </button>
    </section>
  );
};
