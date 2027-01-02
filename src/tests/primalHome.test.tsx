import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { jungleTheme } from '../themes/jungle';
import { HuntHub } from '../components/primal/HuntHub';
import { JungleBackground } from '../components/JungleBackground';
import { GameModeType, GameStats, StoredRound } from '../types/game';

const NOW = new Date(2027, 0, 1, 18, 0, 0).getTime();
const DAY = 86_400_000;

const round = (mode: GameModeType, ts: number, accuracy: number): StoredRound => ({
  ts,
  mode,
  modeName: mode,
  score: accuracy,
  misses: 100 - accuracy,
  accuracy,
  bestStreak: 5,
});

const statsWith = (rounds: StoredRound[]): GameStats => ({
  version: 1,
  rounds,
  pbs: rounds.reduce<GameStats['pbs']>((pbs, r) => {
    const prev = pbs[r.mode];
    if (!prev || prev.accuracy < r.accuracy) pbs[r.mode] = { score: r.score, accuracy: r.accuracy, bestStreak: r.bestStreak };
    return pbs;
  }, {}),
});

const renderHub = (stats: GameStats, overrides: Partial<Parameters<typeof HuntHub>[0]> = {}) => {
  const props = {
    stats,
    playerName: 'Monster',
    cueIntensity: 'standard' as const,
    hapticsEnabled: false,
    isNightGuardrailActive: false,
    onStart: vi.fn(),
    onOpenRunway: vi.fn(),
    onOpenCoachMode: vi.fn(),
    onViewStats: vi.fn(),
    onBrowseInstincts: vi.fn(),
    nowTs: NOW,
    ...overrides,
  };
  render(
    <ThemeProvider theme={jungleTheme}>
      <HuntHub {...props} />
    </ThemeProvider>,
  );
  return props;
};

describe('Hunt hub (returning players home)', () => {
  it('starts the weakest tracked instinct with one tap', () => {
    const stats = statsWith([
      // Three sessions unlock Jaguar (multiTarget), so two instincts are tracked.
      round('quickTap', NOW - 3 * DAY, 80),
      round('quickTap', NOW - 2 * DAY, 85),
      round('quickTap', NOW - DAY, 90),
      round('multiTarget', NOW - 2 * 60_000, 40),
    ]);
    const props = renderHub(stats);

    expect(screen.getByRole('heading', { name: /the hunt is on, monster/i })).toBeInTheDocument();
    expect(screen.getByText(/Today's instinct · Jaguar/i)).toBeInTheDocument();
    expect(screen.getByTestId('hunt-rank')).toHaveTextContent('Rank · CANOPY');
    fireEvent.click(screen.getByRole('button', { name: 'Hunt now' }));
    expect(props.onStart).toHaveBeenCalledWith('multiTarget', undefined, { cueIntensity: 'standard', hapticsEnabled: false });
  });

  it('falls back to Cobra Strike when fewer than two instincts are tracked', () => {
    const props = renderHub(statsWith([round('quickTap', NOW - 60_000, 70)]));
    expect(screen.getByText('Cobra Strike')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hunt now' }));
    expect(props.onStart).toHaveBeenCalledWith('quickTap', undefined, expect.any(Object));
  });

  it('shows the real streak, score and weekly count, and lights one claw mark per streak day', () => {
    const stats = statsWith([
      round('quickTap', NOW - 2 * DAY, 60),
      round('quickTap', NOW - DAY, 65),
      round('quickTap', NOW - 60_000, 72),
    ]);
    const { container } = render(
      <ThemeProvider theme={jungleTheme}>
        <HuntHub
          stats={stats}
          playerName="Monster"
          cueIntensity="standard"
          hapticsEnabled={false}
          isNightGuardrailActive={false}
          onStart={vi.fn()}
          onOpenRunway={vi.fn()}
          onOpenCoachMode={vi.fn()}
          onViewStats={vi.fn()}
          onBrowseInstincts={vi.fn()}
          nowTs={NOW}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('72')).toBeInTheDocument();
    expect(container.querySelectorAll('.hunt-streak-mark[data-on="true"]').length).toBe(3);
    expect(screen.getByRole('progressbar', { name: 'Weekly rounds' })).toHaveAttribute('aria-valuenow');
  });

  it('rests the hunt in the bedtime window', () => {
    renderHub(statsWith([round('quickTap', NOW - 60_000, 70)]), { isNightGuardrailActive: true });
    expect(screen.queryByRole('button', { name: 'Hunt now' })).not.toBeInTheDocument();
    expect(screen.getByText(/hunt rests tonight/i)).toBeInTheDocument();
  });

  it('opens the other tools, and shows Sport Vision only when it is offered', () => {
    const props = renderHub(statsWith([round('quickTap', NOW - 60_000, 70)]));
    expect(screen.queryByTestId('hub-open-sport-vision')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Runway/ }));
    fireEvent.click(screen.getByRole('button', { name: /Coach/ }));
    fireEvent.click(screen.getByRole('button', { name: /My marks/ }));
    expect(props.onOpenRunway).toHaveBeenCalled();
    expect(props.onOpenCoachMode).toHaveBeenCalled();
    expect(props.onViewStats).toHaveBeenCalled();
  });
});

describe('Primal backdrop', () => {
  const mockMatchMedia = (matches: (query: string) => boolean) => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: matches(query),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  };

  it('drops embers and motion when Reduced Motion is on', () => {
    mockMatchMedia(query => query.includes('reduce'));
    const { container } = render(
      <ThemeProvider theme={jungleTheme}>
        <JungleBackground />
      </ThemeProvider>,
    );
    expect(container.querySelector('[data-backdrop="primal"]')).toBeInTheDocument();
    expect(screen.queryAllByTestId('primal-ember')).toHaveLength(0);
    expect(container.querySelector('.primal-claw-rake')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('keeps a lighter set of embers on phones', () => {
    mockMatchMedia(query => query.includes('coarse'));
    render(
      <ThemeProvider theme={jungleTheme}>
        <JungleBackground />
      </ThemeProvider>,
    );
    expect(screen.getAllByTestId('primal-ember')).toHaveLength(6);
    vi.unstubAllGlobals();
  });

  it('stays calm in low-stimulation rounds', () => {
    mockMatchMedia(() => false);
    render(
      <ThemeProvider theme={jungleTheme}>
        <JungleBackground intensity="low" particles={false} animalEyes={false} />
      </ThemeProvider>,
    );
    expect(screen.queryAllByTestId('primal-ember')).toHaveLength(0);
    expect(screen.queryAllByTestId('predator-eyes')).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});
