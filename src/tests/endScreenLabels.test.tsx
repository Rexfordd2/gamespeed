import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndScreen } from '../components/EndScreen';
import { StatsScreen } from '../components/StatsScreen';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import type { GameResult, StoredRound } from '../types/game';
import { deriveReadinessMetrics } from '../utils/readinessMetrics';
import { getPersonalRoundRank } from '../utils/progression';
import { loadStats, recordRound } from '../utils/sessionStats';
import startScreenSource from '../components/StartScreen.tsx?raw';
import statsScreenSource from '../components/StatsScreen.tsx?raw';
import progressionSource from '../utils/progression.ts?raw';

vi.mock('../components/AuthPanel', () => ({ AuthPanel: () => null }));

const quickTap = (bestStreak: number, score = 10): GameResult => {
  const base: GameResult = {
    mode: 'quickTap',
    modeName: 'Quick Tap',
    score,
    misses: 0,
    bestStreak,
    totalAttempts: score,
    streakRuns: bestStreak > 0 ? [bestStreak] : [],
  };
  return { ...base, readinessMetrics: deriveReadinessMetrics(base) };
};

const renderEnd = (result: GameResult) =>
  render(
    <ThemeProvider theme={jungleTheme}>
      <EndScreen
        result={result}
        onPlayAgain={() => undefined}
        onMainMenu={() => undefined}
        onViewStats={() => undefined}
        onStartMode={() => undefined}
        firstRunSelection={null}
        showOnboardingChecklist={false}
        showDeferredAccountPrompt={false}
        isSignedIn={false}
        totalRoundsCompleted={loadStats().rounds.length}
        stats={loadStats()}
        roundProgressDelta={null}
        playerName="You"
      />
    </ThemeProvider>,
  );

const writeText = vi.fn(async (_value: string) => undefined);

beforeEach(() => {
  localStorage.clear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
afterEach(cleanup);

const copyCard = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Copy score card' }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  return writeText.mock.calls[0]![0];
};

describe('result labels', () => {
  it.each([0, 1, 4])('shows the same best streak on screen and on the copied card (%i)', async streak => {
    const result = quickTap(streak);
    recordRound(result);
    renderEnd(result);

    expect(document.body.textContent).toContain(`Best streak ${streak}`);
    expect(document.body.textContent).toContain(`Streak quality ${result.readinessMetrics!.streakQualityPct}%`);
    expect(await copyCard()).toContain(`Best streak: ${streak}`);
  });

  it('claims no rank or percentile for a first round', async () => {
    const result = quickTap(4);
    recordRound(result);
    renderEnd(result);

    const card = await copyCard();
    for (const text of [document.body.textContent ?? '', card]) {
      expect(text).toContain('First saved round');
      expect(text).not.toMatch(/percentile|\d(st|nd|rd|th) of|APEX|PREDATOR/i);
    }
  });

  it('ranks only against the player\'s own saved rounds and says how many', async () => {
    recordRound(quickTap(9, 30), { ts: 1_000 });
    recordRound(quickTap(8, 25), { ts: 2_000 });
    const result = quickTap(4, 12);
    recordRound(result, { ts: 3_000 });
    renderEnd(result);

    const card = await copyCard();
    expect(document.body.textContent).toContain('3rd of 3');
    expect(card).toContain('3rd of my last 3 saved rounds in this mode');
    expect(card).not.toMatch(/percentile/i);
  });
});

describe('getPersonalRoundRank', () => {
  const round = (score: number): StoredRound => recordRound(quickTap(2, score), { ts: score });

  it('gives ties the same rank and the best round first place', () => {
    const best = round(30);
    const tieA = round(20);
    const tieB = recordRound(quickTap(2, 20), { ts: 21 });
    const stats = loadStats();
    expect(getPersonalRoundRank(best, stats)).toMatchObject({ rank: 1, total: 3, label: '1st of 3' });
    expect(getPersonalRoundRank(tieA, stats)?.rank).toBe(2);
    expect(getPersonalRoundRank(tieB, stats)?.rank).toBe(2);
  });
});

describe('no invented players', () => {
  const INVENTED = /\b(Kai|Rhea|Milo|Jules)\b/;
  it('is gone from the source', () => {
    for (const source of [startScreenSource, statsScreenSource, progressionSource]) {
      expect(source).not.toMatch(INVENTED);
      expect(source).not.toMatch(/leaderboard/i);
    }
  });
  it('is gone from the screens', () => {
    recordRound(quickTap(4));
    render(
      <ThemeProvider theme={jungleTheme}>
        <StatsScreen stats={loadStats()} onClose={() => undefined} />
      </ThemeProvider>,
    );
    expect(document.body.textContent).not.toMatch(INVENTED);
    expect(document.body.textContent).not.toMatch(/leaderboard/i);
  });
});
