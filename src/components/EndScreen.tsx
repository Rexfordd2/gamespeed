import { BodyTrialResultCard } from './BodyTrialResultCard';
import { useTheme } from '../context/ThemeContext';
import { JungleButton } from './JungleButton';
import { JungleBackground } from './JungleBackground';
import { PrimalSigil } from './primal/PrimalSigil';
import { AuthPanel } from './AuthPanel';
import { FirstRunSelection, GameModeType, GameResult, GameStats } from '../types/game';
import { motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PersonalRoundRank,
  RoundProgressDelta,
  buildShareScoreCardText,
  getDailyStreak,
  getModeLabel,
  getPersonalRoundRank,
  getRecentHistory,
  getWeeklyChallenge,
} from '../utils/progression';
import { trackConversionEvent } from '../lib/analytics';
import { getLandingExperimentAssignment } from '../config/landingExperiment';
import { getAnimalInstinct, getExperienceName } from '../config/animalInstincts';
import { buildPerformanceRead, getSubScoreVisibility } from '../utils/performanceRead';

interface EndScreenProps {
  result: GameResult;
  onPlayAgain: () => void;
  onMainMenu: () => void;
  onViewStats: () => void;
  onStartMode: (mode: GameModeType) => void;
  firstRunSelection: FirstRunSelection | null;
  showOnboardingChecklist: boolean;
  showDeferredAccountPrompt: boolean;
  isSignedIn: boolean;
  totalRoundsCompleted: number;
  stats: GameStats;
  roundProgressDelta: RoundProgressDelta | null;
  playerName: string;
  cloudSyncStatus?: 'idle' | 'synced' | 'failed';
}

type ChecklistState = {
  baselineComplete: boolean;
  recommendedModeComplete: boolean;
  threeSessionsComplete: boolean;
  accountComplete: boolean;
};

const CHECKLIST_STORAGE_KEY = 'gamespeed_onboarding_checklist_v1';

const GOAL_LABELS: Record<FirstRunSelection['goal'], string> = {
  firstStepQuickness: 'first-step quickness',
  peripheralAwareness: 'peripheral awareness',
  gameSpeedDecisions: 'game-speed decisions',
  rawReaction: 'raw reaction',
  flickResponse: 'flick response',
  focusUnderPressure: 'focus under pressure',
};

const GOAL_RECOMMENDATIONS: Record<FirstRunSelection['goal'], GameModeType> = {
  firstStepQuickness: 'quickTap',
  peripheralAwareness: 'multiTarget',
  gameSpeedDecisions: 'sequenceMemory',
  rawReaction: 'quickTap',
  flickResponse: 'swipeStrike',
  focusUnderPressure: 'holdTrack',
};

const getRecommendedMode = (selection: FirstRunSelection | null, accuracy: number): GameModeType => {
  if (accuracy < 55) return 'quickTap';
  if (!selection) return 'multiTarget';
  return GOAL_RECOMMENDATIONS[selection.goal];
};

const getDefaultChecklist = (totalRoundsCompleted: number, isSignedIn: boolean): ChecklistState => ({
  baselineComplete: true,
  recommendedModeComplete: false,
  threeSessionsComplete: totalRoundsCompleted >= 3,
  accountComplete: isSignedIn,
});

const loadChecklistState = (totalRoundsCompleted: number, isSignedIn: boolean): ChecklistState => {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return getDefaultChecklist(totalRoundsCompleted, isSignedIn);
    const parsed = JSON.parse(raw) as Partial<ChecklistState>;
    return {
      baselineComplete: true,
      recommendedModeComplete: parsed.recommendedModeComplete ?? false,
      threeSessionsComplete: parsed.threeSessionsComplete ?? totalRoundsCompleted >= 3,
      accountComplete: parsed.accountComplete ?? isSignedIn,
    };
  } catch {
    return getDefaultChecklist(totalRoundsCompleted, isSignedIn);
  }
};

const getLastRoundForResult = (stats: GameStats, result: GameResult) =>
  [...stats.rounds]
    .reverse()
    .find(
      round =>
        round.mode === result.mode &&
        round.score === result.score &&
        round.misses === result.misses &&
        round.bestStreak === result.bestStreak,
    ) ?? null;

const copyText = async (value: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
  document.body.removeChild(input);
};

export const EndScreen = ({
  result,
  onPlayAgain,
  onMainMenu,
  onViewStats,
  onStartMode,
  firstRunSelection,
  showOnboardingChecklist,
  showDeferredAccountPrompt,
  isSignedIn,
  totalRoundsCompleted,
  stats,
  roundProgressDelta,
  playerName,
  cloudSyncStatus = 'idle',
}: EndScreenProps) => {
  const { theme } = useTheme();
  const landingExperiment = useMemo(() => getLandingExperimentAssignment(), []);
  const totalAttempts = result.totalAttempts ?? result.score + result.misses;
  const accuracy = totalAttempts > 0 ? Math.round((result.score / totalAttempts) * 100) : 0;
  const readiness = result.readinessMetrics;
  const recommendedMode = getRecommendedMode(firstRunSelection, accuracy);
  const recommendedModeName = getExperienceName(recommendedMode);
  const performanceRead = useMemo(
    () => buildPerformanceRead({ result, stats, roundProgressDelta }),
    [result, roundProgressDelta, stats],
  );
  const subScores = getSubScoreVisibility(result.mode);
  const instinct = getAnimalInstinct(result.mode);
  const [checklist, setChecklist] = useState<ChecklistState>(() => loadChecklistState(totalRoundsCompleted, isSignedIn));
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const hasTrackedSignupPrompt = useRef(false);

  const recentHistory = getRecentHistory(stats, 5);
  const dailyStreak = getDailyStreak(stats);
  const weeklyChallenge = getWeeklyChallenge(stats);
  const latestRound = getLastRoundForResult(stats, result);
  const personalRank: PersonalRoundRank | null = latestRound ? getPersonalRoundRank(latestRound, stats) : null;
  const rankTone = personalRank?.tone ?? theme.targetColor;

  useEffect(() => {
    setChecklist(prev => ({
      ...prev,
      baselineComplete: true,
      threeSessionsComplete: prev.threeSessionsComplete || totalRoundsCompleted >= 3,
      accountComplete: prev.accountComplete || isSignedIn,
    }));
  }, [isSignedIn, totalRoundsCompleted]);

  useEffect(() => {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(checklist));
    } catch {
      // ignore
    }
  }, [checklist]);

  useEffect(() => {
    trackConversionEvent('results_view', {
      mode: result.mode,
      score: result.score,
      misses: result.misses,
      bestStreak: result.bestStreak,
      totalRoundsCompleted,
      experimentVariant: landingExperiment.id,
      firstRunPersona: firstRunSelection?.persona ?? null,
      firstRunGoal: firstRunSelection?.goal ?? null,
    });
  }, [
    firstRunSelection?.goal,
    firstRunSelection?.persona,
    landingExperiment.id,
    result.bestStreak,
    result.misses,
    result.mode,
    result.score,
    totalRoundsCompleted,
  ]);

  useEffect(() => {
    if (!showDeferredAccountPrompt || hasTrackedSignupPrompt.current) {
      return;
    }
    hasTrackedSignupPrompt.current = true;
    trackConversionEvent('signup_prompt_shown', {
      totalRoundsCompleted,
      isSignedIn,
      experimentVariant: landingExperiment.id,
    });
  }, [isSignedIn, landingExperiment.id, showDeferredAccountPrompt, totalRoundsCompleted]);

  const checklistItems = useMemo(
    () => [
      { label: 'Baseline test completed', checked: checklist.baselineComplete },
      { label: `Run ${recommendedModeName} next`, checked: checklist.recommendedModeComplete },
      { label: 'Complete 3 total sessions', checked: checklist.threeSessionsComplete },
      { label: 'Create account to sync progress', checked: checklist.accountComplete },
    ],
    [checklist, recommendedModeName],
  );

  const handleStartRecommended = () => {
    setChecklist(prev => ({ ...prev, recommendedModeComplete: true }));
    onStartMode(recommendedMode);
  };

  const handleCopyScoreCard = async () => {
    if (!latestRound || !personalRank) return;
    trackConversionEvent('share_score_click', {
      mode: latestRound.mode,
      score: latestRound.score,
      accuracy: latestRound.accuracy,
      experimentVariant: landingExperiment.id,
    });
    const content = buildShareScoreCardText({
      round: latestRound,
      personalRank,
      dailyStreak,
      newPb: roundProgressDelta?.newPb ?? false,
    });
    try {
      await copyText(content);
      setShareStatus('copied');
      window.setTimeout(() => setShareStatus('idle'), 1600);
    } catch {
      setShareStatus('error');
    }
  };

  return (
    <div
      className="relative w-full overflow-y-auto overflow-x-hidden"
      style={{
        minHeight: '100dvh',
        backgroundColor: theme.backgroundColor,
        paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <JungleBackground />
      <div className="relative z-10 mx-auto flex min-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col items-center px-4 py-4 sm:px-6 sm:py-8">
        <motion.div
          initial={{ y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="primal-panel mb-3 w-full p-4 sm:mb-4 sm:p-6"
        >
          <div className="primal-claws" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] opacity-65" style={{ color: theme.textColor }}>GameSpeed Score</p>
              <p className="primal-title font-display mt-2 text-6xl leading-none font-black italic tabular-nums sm:text-8xl">{readiness?.readinessScore ?? accuracy}</p>
              <p className="mt-2 flex items-center gap-2 text-sm font-semibold" style={{ color: theme.textColor }}><PrimalSigil mode={result.mode} size={28} /><span className="opacity-90">{instinct.experienceName}</span></p>
              <p className="mt-1 text-xs opacity-65" style={{ color: theme.textColor }}>{instinct.mechanicName}</p>
              <p className="mt-2 text-sm font-semibold" style={{ color: theme.targetColor }}>{performanceRead.headline}</p>
              <p className="mt-2 text-xs opacity-70 tabular-nums" style={{ color: theme.textColor }}>
                <span>Final Score</span>: {result.score}
              </p>
            </div>
            <div className="rounded-2xl px-3.5 py-3 text-right" style={{ backgroundColor: `${rankTone}18`, border: `1px solid ${rankTone}66` }}>
              <p className="text-[10px] uppercase tracking-[0.16em] opacity-75" style={{ color: theme.textColor }}>Your saved rounds</p>
              <p className="font-display mt-1 text-lg leading-tight font-black" style={{ color: rankTone }}>{personalRank?.label ?? 'Not saved'}</p>
              <p className="text-xs font-semibold mt-0.5" style={{ color: theme.textColor }}>
                Accuracy {readiness?.decisionAccuracyPct ?? accuracy}%
              </p>
              <p className="text-xs mt-1" style={{ color: theme.textColor, opacity: 0.78 }}>
                Late {readiness?.lateDecisionRatePct ?? 0}% | Best streak {result.bestStreak}
              </p>
              {readiness && (
                <p className="text-xs mt-1" style={{ color: theme.textColor, opacity: 0.78 }}>
                  Streak quality {readiness.streakQualityPct}%
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div className="rounded-xl border px-2 py-2 text-center" style={{ borderColor: `${theme.targetColor}33` }}>
              <p className="text-[9px] uppercase tracking-[0.12em] opacity-60" style={{ color: theme.textColor }}>
                {result.inputMethod === 'body' ? 'Camera est.' : 'Reaction'}
              </p>
              <p className="text-sm font-bold tabular-nums" style={{ color: theme.textColor }}>
                {readiness?.reactionTimeMs.median ?? result.medianReactionTimeMs ?? '—'}
                {(readiness?.reactionTimeMs.median ?? result.medianReactionTimeMs) ? 'ms' : ''}
              </p>
            </div>
            {subScores.vision && (
              <div className="rounded-xl border px-2 py-2 text-center" style={{ borderColor: `${theme.targetColor}33` }}>
                <p className="text-[9px] uppercase tracking-[0.12em] opacity-60" style={{ color: theme.textColor }}>Vision</p>
                <p className="text-sm font-bold tabular-nums" style={{ color: theme.textColor }}>{readiness?.visualFocusPct ?? '—'}%</p>
              </div>
            )}
            {subScores.control && (
              <div className="rounded-xl border px-2 py-2 text-center" style={{ borderColor: `${theme.targetColor}33` }}>
                <p className="text-[9px] uppercase tracking-[0.12em] opacity-60" style={{ color: theme.textColor }}>Control</p>
                <p className="text-sm font-bold tabular-nums" style={{ color: theme.textColor }}>{readiness?.consistencyPct ?? '—'}%</p>
              </div>
            )}
            {subScores.memory && (
              <div className="rounded-xl border px-2 py-2 text-center" style={{ borderColor: `${theme.targetColor}33` }}>
                <p className="text-[9px] uppercase tracking-[0.12em] opacity-60" style={{ color: theme.textColor }}>Memory</p>
                <p className="text-sm font-bold tabular-nums" style={{ color: theme.textColor }}>{accuracy}%</p>
              </div>
            )}
            {subScores.awareness && (
              <div className="rounded-xl border px-2 py-2 text-center" style={{ borderColor: `${theme.targetColor}33` }}>
                <p className="text-[9px] uppercase tracking-[0.12em] opacity-60" style={{ color: theme.textColor }}>Awareness</p>
                <p className="text-sm font-bold tabular-nums" style={{ color: theme.textColor }}>{readiness?.visualFocusPct ?? '—'}%</p>
              </div>
            )}
          </div>
        </motion.div>

        <BodyTrialResultCard result={result} />

        {cloudSyncStatus === 'failed' && (
          <div
            className="mb-3 w-full rounded-2xl px-4 py-3 sm:mb-4"
            role="status"
            style={{
              backgroundColor: 'rgba(232, 164, 58, 0.12)',
              border: '1px solid rgba(232, 164, 58, 0.45)',
            }}
          >
            <p className="font-display text-sm font-bold uppercase tracking-[0.12em]" style={{ color: '#E8A43A' }}>
              Trail lost
            </p>
            <p className="mt-1 text-sm leading-relaxed" style={{ color: theme.textColor, opacity: 0.86 }}>
              Cloud sync failed. Your local result is still safe on this device.
            </p>
          </div>
        )}

        <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(255, 91, 31, 0.1)', border: '1px solid rgba(255, 177, 59, 0.3)' }}>
          <p className="mb-2 text-[10px] uppercase tracking-widest opacity-60 sm:text-xs" style={{ color: theme.textColor }}>What this trains</p>
          <p className="text-sm leading-relaxed" style={{ color: theme.textColor, opacity: 0.9 }}>
            {performanceRead.whatThisTrains}
          </p>
        </div>

        <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(76, 201, 240, 0.08)', border: '1px solid rgba(76, 201, 240, 0.28)' }}>
          <p className="mb-2 text-[10px] uppercase tracking-widest opacity-60 sm:text-xs" style={{ color: theme.textColor }}>Coach&apos;s read</p>
          <p className="text-sm leading-relaxed" style={{ color: theme.textColor, opacity: 0.9 }}>
            {performanceRead.coachRead}
          </p>
          <p className="mt-2 text-xs opacity-65" style={{ color: theme.textColor }}>
            {performanceRead.disclaimer}
          </p>
        </div>

        <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56, 189, 248, 0.28)' }}>
          <p className="mb-2 text-[10px] text-center uppercase tracking-widest opacity-60 sm:text-xs" style={{ color: theme.textColor }}>Results Dashboard</p>
          <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3 sm:gap-2">
            <div><p className="text-2xl font-black tabular-nums" style={{ color: '#4CC9F0' }}>{dailyStreak}</p><p className="text-[10px] uppercase tracking-[0.13em] opacity-60 mt-1" style={{ color: theme.textColor }}>Daily streak</p></div>
            <div><p className="text-lg font-bold" style={{ color: '#FFB13B' }}>{recommendedModeName}</p><p className="text-[10px] uppercase tracking-[0.13em] opacity-60 mt-1" style={{ color: theme.textColor }}>Recommended Next Instinct</p></div>
            <div><p className="text-2xl font-black tabular-nums" style={{ color: weeklyChallenge.completed ? '#52F28C' : '#E8A43A' }}>{weeklyChallenge.roundsDone}/{weeklyChallenge.roundsTarget}</p><p className="text-[10px] uppercase tracking-[0.13em] opacity-60 mt-1" style={{ color: theme.textColor }}>Weekly challenge</p></div>
          </div>
          {firstRunSelection && <p className="mt-3 text-xs text-center" style={{ color: theme.textColor, opacity: 0.72 }}>Built for {firstRunSelection.persona} focus: {GOAL_LABELS[firstRunSelection.goal]}.</p>}
        </div>

        {roundProgressDelta && (
          <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(74, 222, 128, 0.07)', border: '1px solid rgba(74, 222, 128, 0.26)' }}>
            <p className="text-[10px] uppercase tracking-[0.16em] opacity-65 mb-2" style={{ color: theme.textColor }}>Personal Best Tracker</p>
            <p className="text-xs" style={{ color: theme.textColor }}>
              Score {roundProgressDelta.scoreDelta >= 0 ? '+' : ''}
              {roundProgressDelta.scoreDelta} | Accuracy{' '}
              {roundProgressDelta.accuracyDelta >= 0 ? '+' : ''}
              {roundProgressDelta.accuracyDelta}% | Streak{' '}
              {roundProgressDelta.streakDelta >= 0 ? '+' : ''}
              {roundProgressDelta.streakDelta}
            </p>
          </div>
        )}

        <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(10, 4, 1, 0.72)', border: `1px solid ${theme.textColor}2a` }}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[10px] uppercase tracking-[0.16em] opacity-65" style={{ color: theme.textColor }}>Shareable score card</p>
          <button type="button" onClick={handleCopyScoreCard} className="ui-secondary-button px-3 py-1.5 text-xs" style={{ color: theme.textColor, borderColor: `${theme.textColor}48` }}>Copy score card</button>
          </div>
          {shareStatus !== 'idle' && <p className="mt-2 text-xs font-semibold" style={{ color: shareStatus === 'copied' ? '#4ade80' : '#f87171' }}>{shareStatus === 'copied' ? 'Score card copied to clipboard.' : 'Unable to copy right now.'}</p>}
        </div>

        <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(10, 4, 1, 0.72)', border: `1px solid ${theme.textColor}24` }}>
          <p className="text-[10px] uppercase tracking-[0.16em] opacity-65 mb-2" style={{ color: theme.textColor }}>Session history</p>
          <div className="space-y-2">
            {recentHistory.map(round => (
              <div key={`${round.ts}-${round.clientRoundId ?? 'local'}`} className="flex items-center justify-between text-xs">
                <p style={{ color: theme.textColor, opacity: 0.85 }}>{getModeLabel(round.mode)} | {new Date(round.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
                <p className="tabular-nums" style={{ color: theme.targetColor }}>{round.score} / {round.accuracy}%</p>
              </div>
            ))}
          </div>
        </div>

        {showOnboardingChecklist && (
          <div className="mb-3 w-full rounded-2xl px-4 py-4 sm:mb-4 sm:px-5" style={{ backgroundColor: 'rgba(74, 222, 128, 0.07)', border: '1px solid rgba(74, 222, 128, 0.3)' }}>
            <p className="text-[10px] sm:text-xs uppercase tracking-widest opacity-70 mb-3" style={{ color: theme.textColor }}>Onboarding Checklist</p>
            <div className="space-y-2.5">
              {checklistItems.map(item => (
                <label key={item.label} className="flex items-center gap-2.5">
                  <input type="checkbox" checked={item.checked} onChange={event => {
                    if (item.label === `Run ${recommendedModeName} next`) setChecklist(prev => ({ ...prev, recommendedModeComplete: event.target.checked }));
                    if (item.label === 'Complete 3 total sessions') setChecklist(prev => ({ ...prev, threeSessionsComplete: event.target.checked }));
                    if (item.label === 'Create account to sync progress') setChecklist(prev => ({ ...prev, accountComplete: event.target.checked }));
                  }} className="h-4 w-4 rounded" disabled={item.label === 'Baseline test completed'} />
                  <span className="text-sm" style={{ color: theme.textColor, opacity: 0.9 }}>{item.label}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {showDeferredAccountPrompt && (
          <div className="mb-3 w-full sm:mb-4">
            <p className="mb-2 text-xs uppercase tracking-[0.16em]" style={{ color: theme.targetColor }}>Save this progress</p>
            <AuthPanel />
          </div>
        )}

          <motion.div className="flex w-full flex-col gap-2.5 sm:gap-3">
          <JungleButton onClick={handleStartRecommended} className="w-full py-4 text-lg font-bold uppercase">TRAIN: {recommendedModeName}</JungleButton>
          <JungleButton onClick={onPlayAgain} className="w-full py-4 text-lg font-bold uppercase">Replay</JungleButton>
          <button type="button" onClick={onViewStats} className="ui-secondary-button w-full py-3" style={{ color: theme.targetColor, borderColor: `${theme.targetColor}55` }}>Compare My Score</button>
          <button type="button" onClick={onMainMenu} className="ui-secondary-button w-full py-3" style={{ color: theme.textColor, borderColor: `${theme.textColor}40` }}>Main Menu</button>
        </motion.div>
        <p className="mt-4 text-xs opacity-55" style={{ color: theme.textColor }}>Athlete profile: {playerName}</p>
      </div>
    </div>
  );
};
