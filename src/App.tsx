import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { jungleTheme } from './themes/jungle';
import { AudioManager } from './components/AudioManager';
import { StartScreen } from './components/StartScreen';
import { Game } from './components/Game';
import { BodySwipeSession } from './components/BodySwipeSession';
import { bodyModesEnabled, bodyReactionTrialsEnabled, headScanCheckEnabled, sportVisionEnabled } from './config/featureFlags';
import {
  bodyModeAccess,
  loadBodyControlSettings,
  resolveInputMethodForRound,
  saveBodyControlSettings,
} from './utils/ageGate';
import { EndScreen } from './components/EndScreen';
import { StatsScreen } from './components/StatsScreen';
import { AudioToggle } from './components/AudioToggle';
import { BenchmarkPage } from './components/BenchmarkPage';
import { PreGameRunway } from './components/PreGameRunway';
import { SportVisionScreen } from './components/SportVisionScreen';
import { CoachMode } from './components/CoachMode';
import { AthleteHouzeReturnBar } from './components/AthleteHouzeReturnBar';
import { NotFoundPage, PrivacyStatusPage } from './components/PublicNoticePage';
import {
  FirstRunSelection,
  GameStats,
  GameModeType,
  GameState,
  GameResult,
  CueIntensity,
  SessionOptions,
  SoundTrainingSettings,
  BodyControlSettings,
  InputMethod,
} from './types/game';
import { resolvePlayableMode } from './utils/gameModes';
import {
  adoptAnonymousStatsForUser,
  getComparablePersonalBest,
  loadStats,
  mergeStoredRounds,
  recordRound,
  setStatsStorageOwner,
} from './utils/sessionStats';
import {
  createClientRoundId,
  fetchCloudRounds,
  syncRoundToCloud,
  syncRoundsToCloud,
} from './utils/roundSync';
import { useAuth } from './context/AuthContext';
import { RoundProgressDelta, getDailyStreak, getRoundProgressDelta } from './utils/progression';
import { trackConversionEvent } from './lib/analytics';
import { getLandingExperimentAssignment } from './config/landingExperiment';
import { SportType, loadSelectedSport, saveSelectedSport } from './config/sports';
import {
  NightGuardrailSettings,
  acknowledgeNightBeforeReminder,
  getNextBedtime,
  getNextReminderDelayMs,
  loadNightGuardrailSettings,
  saveNightGuardrailSettings,
  shouldTriggerInAppReminder,
  shouldUseLowStimulusMode,
} from './utils/nightGuardrail';
import { getDefaultHapticsEnabled } from './utils/haptics';
import {
  DEFAULT_SOUND_TRAINING_SETTINGS,
  loadSoundTrainingSettings,
  primeSoundCues,
  saveSoundTrainingSettings,
  usesSound,
} from './utils/soundCues';

const FIRST_RUN_COMPLETE_STORAGE_KEY = 'gamespeed_first_run_complete_v1';
const CUE_INTENSITY_STORAGE_KEY = 'gamespeed_cue_intensity_v1';
const HAPTICS_ENABLED_STORAGE_KEY = 'gamespeed_haptics_enabled_v1';
const BENCHMARK_ROUTE_PATH = '/benchmark';
const RUNWAY_ROUTE_PATH = '/runway';
const PRIVACY_ROUTE_PATH = '/privacy';
const HOME_ROUTE_PATHS = new Set(['/', '', '/index.html']);
const ROUTE_QUERY_KEY = 'view';
type PublicRoute = 'home' | 'benchmark' | 'runway' | 'sport-vision' | 'privacy' | 'notFound';

const RAW_BASE_PATH = import.meta.env.BASE_URL || '/';
const APP_BASE_PATH =
  RAW_BASE_PATH === '/'
    ? '/'
    : `/${RAW_BASE_PATH.replace(/^\/+/, '').replace(/\/+$/, '')}/`;

const stripAppBasePath = (pathname: string) => {
  if (APP_BASE_PATH === '/') return pathname;
  const baseWithoutTrailingSlash = APP_BASE_PATH.endsWith('/')
    ? APP_BASE_PATH.slice(0, -1)
    : APP_BASE_PATH;
  if (!pathname.startsWith(baseWithoutTrailingSlash)) {
    return pathname;
  }
  const stripped = pathname.slice(baseWithoutTrailingSlash.length);
  return stripped.startsWith('/') ? stripped : `/${stripped}`;
};

const withAppBasePath = (pathname: string) => {
  if (APP_BASE_PATH === '/') return pathname;
  const baseWithoutTrailingSlash = APP_BASE_PATH.endsWith('/')
    ? APP_BASE_PATH.slice(0, -1)
    : APP_BASE_PATH;
  return `${baseWithoutTrailingSlash}${pathname}`;
};

const getPublicRouteFromLocation = (pathname: string, search: string): PublicRoute => {
  const params = new URLSearchParams(search);
  const queryRoute = params.get(ROUTE_QUERY_KEY);
  if (queryRoute === 'benchmark' || queryRoute === 'runway' || queryRoute === 'home') {
    return queryRoute;
  }
  // Sport Vision opens only when its switch is on; otherwise the link shows home.
  if (queryRoute === 'sport-vision') return sportVisionEnabled() ? 'sport-vision' : 'home';
  const normalizedPath = stripAppBasePath(pathname).toLowerCase().replace(/(.)\/+$/, '$1');
  if (HOME_ROUTE_PATHS.has(normalizedPath)) return 'home';
  if (normalizedPath === BENCHMARK_ROUTE_PATH) return 'benchmark';
  if (normalizedPath === RUNWAY_ROUTE_PATH) return 'runway';
  if (normalizedPath === PRIVACY_ROUTE_PATH) return 'privacy';
  return 'notFound';
};

const loadFirstRunComplete = () => {
  try {
    return localStorage.getItem(FIRST_RUN_COMPLETE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const resolveCueIntensity = (value: string | null): CueIntensity => {
  if (value === 'minimal' || value === 'standard' || value === 'guided') {
    return value;
  }
  return 'standard';
};

const loadCueIntensityPreference = (): CueIntensity => {
  try {
    return resolveCueIntensity(localStorage.getItem(CUE_INTENSITY_STORAGE_KEY));
  } catch {
    return 'standard';
  }
};

const loadHapticsPreference = () => {
  try {
    const stored = localStorage.getItem(HAPTICS_ENABLED_STORAGE_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
    return getDefaultHapticsEnabled();
  } catch {
    return getDefaultHapticsEnabled();
  }
};

export const App = () => {
  const { user, profile } = useAuth();
  const landingExperiment = useMemo(() => getLandingExperimentAssignment(), []);
  const [publicRoute, setPublicRoute] = useState<PublicRoute>(() =>
    typeof window === 'undefined'
      ? 'home'
      : getPublicRouteFromLocation(window.location.pathname, window.location.search),
  );
  const [gameState, setGameState] = useState<GameState>('start');
  const [selectedMode, setSelectedMode] = useState<GameModeType>('quickTap');
  const [selectedSport, setSelectedSport] = useState<SportType>(loadSelectedSport);
  const [firstRunSelection, setFirstRunSelection] = useState<FirstRunSelection | null>(null);
  const [lastRoundSelection, setLastRoundSelection] = useState<FirstRunSelection | null>(null);
  const [isFirstRunComplete, setIsFirstRunComplete] = useState<boolean>(loadFirstRunComplete);
  const [showPostFirstSessionChecklist, setShowPostFirstSessionChecklist] = useState(false);
  const [statsSnapshot, setStatsSnapshot] = useState<GameStats>(() => loadStats());
  const [nightGuardrailSettings, setNightGuardrailSettings] = useState<NightGuardrailSettings>(
    loadNightGuardrailSettings,
  );
  const [showNightReminder, setShowNightReminder] = useState(false);
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [cueIntensityPreference, setCueIntensityPreference] = useState<CueIntensity>(loadCueIntensityPreference);
  const [hapticsPreference, setHapticsPreference] = useState<boolean>(loadHapticsPreference);
  const [soundTrainingPreference, setSoundTrainingPreference] =
    useState<SoundTrainingSettings>(loadSoundTrainingSettings);
  const [bodyControlPreference, setBodyControlPreference] =
    useState<BodyControlSettings>(loadBodyControlSettings);
  const [activeSessionOptions, setActiveSessionOptions] = useState<{
    lowStimulus: boolean;
    includeRoutine: boolean;
    cueIntensity: CueIntensity;
    hapticsEnabled: boolean;
    soundTraining: SoundTrainingSettings;
    inputMethod: InputMethod;
  }>({
    lowStimulus: false,
    includeRoutine: false,
    cueIntensity: cueIntensityPreference,
    hapticsEnabled: hapticsPreference,
    soundTraining: soundTrainingPreference,
    inputMethod: 'touch',
  });
  const [totalRoundsCompleted, setTotalRoundsCompleted] = useState<number>(statsSnapshot.rounds.length);
  const [roundProgressDelta, setRoundProgressDelta] = useState<RoundProgressDelta | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'synced' | 'failed'>('idle');
  const [screenTransitionKey, setScreenTransitionKey] = useState(0);
  const [gameResult, setGameResult] = useState<GameResult>({
    score: 0,
    misses: 0,
    bestStreak: 0,
    mode: 'quickTap',
    modeName: 'Quick Tap',
  });
  const hasTrackedReturnVisit = useRef(false);
  const hadAuthenticatedUser = useRef<boolean>(!!user);
  const hydratedUserId = useRef<string | null>(null);
  const isNightGuardrailActive = shouldUseLowStimulusMode(nightGuardrailSettings, new Date(clockMs));

  const handleGameStart = (
    mode: GameModeType,
    nextFirstRunSelection?: FirstRunSelection,
    options?: SessionOptions,
  ) => {
    const shouldForceLowStimulus = shouldUseLowStimulusMode(
      nightGuardrailSettings,
      new Date(clockMs),
    );
    const nextSessionOptions = shouldForceLowStimulus
      ? {
          lowStimulus: true,
          includeRoutine: nightGuardrailSettings.includeBreathingRoutine,
          cueIntensity: options?.cueIntensity ?? cueIntensityPreference,
          hapticsEnabled: options?.hapticsEnabled ?? hapticsPreference,
          // Bedtime sessions stay calm: no crowd noise, and cues stay on screen.
          soundTraining: DEFAULT_SOUND_TRAINING_SETTINGS,
          inputMethod: 'touch' as InputMethod,
        }
      : {
          lowStimulus: !!options?.lowStimulus,
          includeRoutine: !!options?.includeRoutine,
          cueIntensity: options?.cueIntensity ?? cueIntensityPreference,
          hapticsEnabled: options?.hapticsEnabled ?? hapticsPreference,
          soundTraining: options?.soundTraining ?? soundTrainingPreference,
          inputMethod: resolveInputMethodForRound(mode, bodyControlPreference, bodyModesEnabled()),
        };
    if (usesSound(nextSessionOptions.soundTraining)) {
      // Phones only allow sound after a tap, so wake the sound engine inside this one.
      primeSoundCues();
    }

    trackConversionEvent('test_start', {
      source: 'app_transition',
      mode: shouldForceLowStimulus ? 'reactionBenchmark' : mode,
      sport: selectedSport,
      firstRun: !isFirstRunComplete,
      experimentVariant: landingExperiment.id,
      persona: nextFirstRunSelection?.persona ?? null,
      goal: nextFirstRunSelection?.goal ?? null,
      lowStimulus: nextSessionOptions.lowStimulus,
    });

    const startMode = shouldForceLowStimulus ? 'reactionBenchmark' : mode;
    const isStartingFirstTest = !isFirstRunComplete && startMode === 'reactionBenchmark';
    if (isStartingFirstTest) {
      trackConversionEvent('first_test_start', {
        source: 'app_transition',
        mode: startMode,
        sport: selectedSport,
        experimentVariant: landingExperiment.id,
        persona: nextFirstRunSelection?.persona ?? null,
        goal: nextFirstRunSelection?.goal ?? null,
      });
    }
    setSelectedMode(resolvePlayableMode(startMode));
    setActiveSessionOptions(nextSessionOptions);
    setFirstRunSelection(nextFirstRunSelection ?? null);
    setCloudSyncStatus('idle');
    setScreenTransitionKey(key => key + 1);
    setGameState('playing');
  };

  const handleGameOver = (result: GameResult) => {
    const isFirstCompletedSession = !isFirstRunComplete;
    const previousStats = loadStats();
    const previousPb = getComparablePersonalBest(previousStats, result);
    const clientRoundId = createClientRoundId();
    const storedRound = recordRound(result, { clientRoundId });
    const nextStats = loadStats();
    const previousStreak = getDailyStreak(previousStats);
    const nextStreak = getDailyStreak(nextStats);
    setGameResult(result);
    setRoundProgressDelta(getRoundProgressDelta(result, previousPb));
    setStatsSnapshot(nextStats);
    setLastRoundSelection(firstRunSelection);
    setTotalRoundsCompleted(nextStats.rounds.length);
    setShowPostFirstSessionChecklist(isFirstCompletedSession);
    setScreenTransitionKey(key => key + 1);
    setGameState('end');
    setFirstRunSelection(null);

    trackConversionEvent('test_completion', {
      mode: result.mode,
      sport: selectedSport,
      score: result.score,
      misses: result.misses,
      bestStreak: result.bestStreak,
      firstRun: isFirstCompletedSession,
      experimentVariant: landingExperiment.id,
      persona: firstRunSelection?.persona ?? null,
      goal: firstRunSelection?.goal ?? null,
    });

    if (isFirstCompletedSession) {
      setIsFirstRunComplete(true);
      trackConversionEvent('first_test_completion', {
        mode: result.mode,
        sport: selectedSport,
        score: result.score,
        misses: result.misses,
        bestStreak: result.bestStreak,
        experimentVariant: landingExperiment.id,
        persona: firstRunSelection?.persona ?? null,
        goal: firstRunSelection?.goal ?? null,
      });
      try {
        localStorage.setItem(FIRST_RUN_COMPLETE_STORAGE_KEY, '1');
      } catch {
        // Ignore storage failures (private mode / quota).
      }
    }

    if (previousStreak === 0 && nextStreak >= 1) {
      trackConversionEvent('streak_start', {
        streakDays: nextStreak,
        sport: selectedSport,
        totalRoundsCompleted: nextStats.rounds.length,
        experimentVariant: landingExperiment.id,
      });
    }

    if (user) {
      void syncRoundToCloud({
        userId: user.id,
        round: storedRound,
      }).then(result => {
        if (result === 'failed') {
          setCloudSyncStatus('failed');
        } else if (result === 'synced') {
          setCloudSyncStatus('synced');
        }
      });
    } else {
      setCloudSyncStatus('idle');
    }
  };

  const handlePlayAgain = () => {
    if (usesSound(activeSessionOptions.soundTraining)) {
      primeSoundCues();
    }
    setShowPostFirstSessionChecklist(false);
    setCloudSyncStatus('idle');
    setScreenTransitionKey(key => key + 1);
    setGameState('playing');
  };

  const handleMainMenu = () => {
    setShowPostFirstSessionChecklist(false);
    setCloudSyncStatus('idle');
    setScreenTransitionKey(key => key + 1);
    setActiveSessionOptions({
      lowStimulus: false,
      includeRoutine: false,
      cueIntensity: cueIntensityPreference,
      hapticsEnabled: hapticsPreference,
      soundTraining: soundTrainingPreference,
      inputMethod: 'touch',
    });
    setGameState('start');
  };

  const handleViewStats = () => {
    setStatsSnapshot(loadStats());
    setGameState('stats');
  };

  const handleSportChange = (sport: SportType) => {
    setSelectedSport(sport);
    saveSelectedSport(sport);
  };

  const handleCueIntensityPreferenceChange = (nextIntensity: CueIntensity) => {
    setCueIntensityPreference(nextIntensity);
    try {
      localStorage.setItem(CUE_INTENSITY_STORAGE_KEY, nextIntensity);
    } catch {
      // Ignore storage failures.
    }
  };

  const handleSoundTrainingPreferenceChange = (nextSettings: SoundTrainingSettings) => {
    setSoundTrainingPreference(nextSettings);
    saveSoundTrainingSettings(nextSettings);
  };

  const handleBodyControlPreferenceChange = (nextSettings: BodyControlSettings) => {
    setBodyControlPreference(nextSettings);
    saveBodyControlSettings(nextSettings);
  };

  const handleHapticsPreferenceChange = (nextEnabled: boolean) => {
    setHapticsPreference(nextEnabled);
    try {
      localStorage.setItem(HAPTICS_ENABLED_STORAGE_KEY, nextEnabled ? '1' : '0');
    } catch {
      // Ignore storage failures.
    }
  };

  const handleCloseStats = () => {
    setGameState('start');
  };

  const handleNightGuardrailSettingsChange = (nextSettings: NightGuardrailSettings) => {
    setNightGuardrailSettings(nextSettings);
    saveNightGuardrailSettings(nextSettings);
  };

  const navigateToPublicRoute = (nextRoute: PublicRoute) => {
    if (typeof window === 'undefined') return;
    const basePathname = withAppBasePath('/');
    const nextUrl =
      nextRoute === 'home'
        ? basePathname
        : `${basePathname}?${ROUTE_QUERY_KEY}=${encodeURIComponent(nextRoute)}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.pushState({}, '', nextUrl);
    }
    setPublicRoute(nextRoute);
  };

  const handleOpenBenchmarkPage = () => {
    navigateToPublicRoute('benchmark');
  };

  const handleReturnHome = () => {
    navigateToPublicRoute('home');
  };

  const handleOpenRunway = () => {
    navigateToPublicRoute('runway');
  };

  const handleOpenSportVision = () => {
    navigateToPublicRoute('sport-vision');
  };

  const handleOpenCoachMode = () => {
    setGameState('coach');
  };

  const resetToEntryShell = useCallback(() => {
    setActiveSessionOptions({
      lowStimulus: false,
      includeRoutine: false,
      cueIntensity: cueIntensityPreference,
      hapticsEnabled: hapticsPreference,
      soundTraining: soundTrainingPreference,
      inputMethod: 'touch',
    });
    setGameState('start');
    if (typeof window !== 'undefined') {
      setPublicRoute(getPublicRouteFromLocation(window.location.pathname, window.location.search));
    }
  }, [cueIntensityPreference, hapticsPreference, soundTrainingPreference]);

  useEffect(() => {
    const isPlaying = gameState === 'playing';
    document.body.classList.toggle('gameplay-scroll-lock', isPlaying);
    return () => {
      document.body.classList.remove('gameplay-scroll-lock');
    };
  }, [gameState]);

  useEffect(() => {
    const onPopState = () => {
      setPublicRoute(getPublicRouteFromLocation(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) {
        return;
      }
      resetToEntryShell();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [resetToEntryShell]);

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setClockMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timerId);
  }, []);

  useEffect(() => {
    const delayMs = getNextReminderDelayMs(nightGuardrailSettings, new Date(clockMs));
    if (delayMs === null) {
      return;
    }

    const timerId = window.setTimeout(() => {
      const now = new Date();
      if (!shouldTriggerInAppReminder(nightGuardrailSettings, now)) {
        return;
      }
      setShowNightReminder(true);
      acknowledgeNightBeforeReminder(getNextBedtime(nightGuardrailSettings.targetBedtime, now));
      setClockMs(now.getTime());
    }, delayMs);

    return () => window.clearTimeout(timerId);
  }, [clockMs, nightGuardrailSettings]);

  useEffect(() => {
    if (gameState !== 'start') {
      document.title = 'GameSpeed';
      return;
    }
    if (publicRoute === 'benchmark') {
      document.title = 'GameSpeed Benchmark Methodology';
      return;
    }
    if (publicRoute === 'runway') {
      document.title = 'GameSpeed Pre-Game Runway';
      return;
    }
    if (publicRoute === 'privacy') {
      document.title = 'GameSpeed Privacy';
      return;
    }
    if (publicRoute === 'notFound') {
      document.title = 'Page not found — GameSpeed';
      return;
    }
    document.title = 'GameSpeed';
  }, [gameState, publicRoute]);

  useEffect(() => {
    if (hasTrackedReturnVisit.current) {
      return;
    }
    if (!isFirstRunComplete && statsSnapshot.rounds.length === 0) {
      return;
    }
    hasTrackedReturnVisit.current = true;
    trackConversionEvent('return_visit', {
      roundsCompleted: statsSnapshot.rounds.length,
      sport: selectedSport,
      firstRunComplete: isFirstRunComplete,
      experimentVariant: landingExperiment.id,
    });
  }, [isFirstRunComplete, landingExperiment.id, selectedSport, statsSnapshot.rounds.length]);

  useEffect(() => {
    const signedInNow = !!user;
    if (!hadAuthenticatedUser.current && signedInNow && totalRoundsCompleted > 0) {
      trackConversionEvent('signup_after_first_session', {
        totalRoundsCompleted,
        sport: selectedSport,
        firstRunComplete: isFirstRunComplete,
        experimentVariant: landingExperiment.id,
      });
    }
    hadAuthenticatedUser.current = signedInNow;
  }, [isFirstRunComplete, landingExperiment.id, selectedSport, totalRoundsCompleted, user]);

  useEffect(() => {
    let cancelled = false;

    const hydrateAccountHistory = async () => {
      if (!user) {
        hydratedUserId.current = null;
        setStatsStorageOwner(null);
        const anonymousStats = loadStats();
        if (!cancelled) {
          setStatsSnapshot(anonymousStats);
          setTotalRoundsCompleted(anonymousStats.rounds.length);
        }
        return;
      }

      if (hydratedUserId.current === user.id) {
        return;
      }

      setStatsStorageOwner(user.id);
      const adoptedStats = adoptAnonymousStatsForUser(user.id);
      if (!cancelled) {
        setStatsSnapshot(adoptedStats);
        setTotalRoundsCompleted(adoptedStats.rounds.length);
      }

      const uploadStatus = await syncRoundsToCloud(user.id, adoptedStats.rounds);
      const cloudHistory = await fetchCloudRounds(user.id);
      if (cancelled) {
        return;
      }

      if (cloudHistory.status === 'failed') {
        setCloudSyncStatus('failed');
        hydratedUserId.current = user.id;
        return;
      }

      const mergedStats = mergeStoredRounds(cloudHistory.rounds);
      setStatsSnapshot(mergedStats);
      setTotalRoundsCompleted(mergedStats.rounds.length);
      if (uploadStatus === 'synced' || cloudHistory.status === 'synced') {
        setCloudSyncStatus('synced');
      }
      hydratedUserId.current = user.id;
    };

    void hydrateAccountHistory();
    return () => {
      cancelled = true;
    };
  }, [user]);

  return (
    <ThemeProvider theme={jungleTheme}>
      <AudioManager>
        <AudioToggle />
        <div key={screenTransitionKey} className="screen-mist-sweep">
        {gameState === 'start' && (
          <>
            <AthleteHouzeReturnBar />
            {publicRoute === 'notFound' ? (
              <NotFoundPage onBackToHome={handleReturnHome} />
            ) : publicRoute === 'privacy' ? (
              <PrivacyStatusPage onBackToHome={handleReturnHome} />
            ) : publicRoute === 'benchmark' ? (
              <BenchmarkPage
                onBackToHome={handleReturnHome}
                onStartBenchmark={() => handleGameStart('reactionBenchmark')}
              />
            ) : publicRoute === 'sport-vision' && sportVisionEnabled() ? (
              <SportVisionScreen
                selectedSport={selectedSport}
                onSportChange={handleSportChange}
                bodyControl={bodyModesEnabled() ? bodyControlPreference : undefined}
                onBodyControlChange={handleBodyControlPreferenceChange}
                onBack={handleReturnHome}
              />
            ) : publicRoute === 'runway' ? (
              <PreGameRunway
                selectedSport={selectedSport}
                onBackToHome={handleReturnHome}
              />
            ) : (
              <StartScreen
                onStart={handleGameStart}
                selectedSport={selectedSport}
                onSportChange={handleSportChange}
                cueIntensity={cueIntensityPreference}
                onCueIntensityChange={handleCueIntensityPreferenceChange}
                hapticsEnabled={hapticsPreference}
                onHapticsEnabledChange={handleHapticsPreferenceChange}
                soundTraining={soundTrainingPreference}
                onSoundTrainingChange={handleSoundTrainingPreferenceChange}
                bodyControl={bodyModesEnabled() ? bodyControlPreference : undefined}
                onBodyControlChange={handleBodyControlPreferenceChange}
                onViewStats={handleViewStats}
                onOpenBenchmarkPage={handleOpenBenchmarkPage}
                onOpenRunway={handleOpenRunway}
                onOpenCoachMode={handleOpenCoachMode}
                onOpenSportVision={sportVisionEnabled() ? handleOpenSportVision : undefined}
                isFirstRun={!isFirstRunComplete}
                stats={statsSnapshot}
                playerName={profile?.display_name || user?.email?.split('@')[0] || 'You'}
                nightGuardrailSettings={nightGuardrailSettings}
                onNightGuardrailSettingsChange={handleNightGuardrailSettingsChange}
                showNightReminder={showNightReminder}
                onDismissNightReminder={() => setShowNightReminder(false)}
                isNightGuardrailActive={isNightGuardrailActive}
              />
            )}
          </>
        )}
        {gameState === 'playing' && activeSessionOptions.inputMethod === 'body' && (
          <BodySwipeSession
            sensitivity={bodyControlPreference.sensitivity}
            reactionTrials={bodyReactionTrialsEnabled()}
            headScan={headScanCheckEnabled() && bodyModeAccess(bodyControlPreference.ageGroup).allowed}
            gameProps={{
              mode: selectedMode,
              selectedSport,
              onGameOver: handleGameOver,
              onMainMenu: handleMainMenu,
              lowStimulusMode: activeSessionOptions.lowStimulus,
              includeBreathingRoutine: activeSessionOptions.includeRoutine,
              cueIntensity: activeSessionOptions.cueIntensity,
              hapticsEnabled: activeSessionOptions.hapticsEnabled,
              soundTraining: activeSessionOptions.soundTraining,
            }}
          />
        )}
        {gameState === 'playing' && activeSessionOptions.inputMethod !== 'body' && (
          <Game
            mode={selectedMode}
            selectedSport={selectedSport}
            onGameOver={handleGameOver}
            onMainMenu={handleMainMenu}
            lowStimulusMode={activeSessionOptions.lowStimulus}
            includeBreathingRoutine={activeSessionOptions.includeRoutine}
            cueIntensity={activeSessionOptions.cueIntensity}
            hapticsEnabled={activeSessionOptions.hapticsEnabled}
            soundTraining={activeSessionOptions.soundTraining}
          />
        )}
        {gameState === 'end' && (
          <EndScreen
            result={gameResult}
            onPlayAgain={handlePlayAgain}
            onMainMenu={handleMainMenu}
            onViewStats={handleViewStats}
            firstRunSelection={lastRoundSelection}
            onStartMode={handleGameStart}
            showOnboardingChecklist={showPostFirstSessionChecklist}
            showDeferredAccountPrompt={!user}
            isSignedIn={!!user}
            totalRoundsCompleted={totalRoundsCompleted}
            stats={statsSnapshot}
            roundProgressDelta={roundProgressDelta}
            playerName={profile?.display_name || user?.email?.split('@')[0] || 'You'}
            cloudSyncStatus={cloudSyncStatus}
          />
        )}
        {gameState === 'stats' && (
          <StatsScreen
            onClose={handleCloseStats}
            stats={statsSnapshot}
          />
        )}
        {gameState === 'coach' && <CoachMode onBack={handleMainMenu} />}
        </div>
      </AudioManager>
    </ThemeProvider>
  );
};
