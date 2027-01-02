import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { PredatorEyes } from './primal/PredatorEyes';
import { useTheme } from '../context/ThemeContext';
import { JungleThemeConfig } from '../types/theme';
import { jungleVisualFallbacks } from '../themes/assetManifest';
import type { InstinctArena } from '../config/animalInstincts';

export type JungleBackgroundIntensity = 'low' | 'medium' | 'high';
export type JunglePerformanceTier = 'neutral' | 'combo' | 'miss' | 'apex';

interface JungleBackgroundProps {
  variant?: InstinctArena | 'default';
  intensity?: JungleBackgroundIntensity;
  mist?: boolean;
  rain?: boolean;
  particles?: boolean;
  animalEyes?: boolean;
  performanceTier?: JunglePerformanceTier;
  className?: string;
}

// Warm arena light for the primal instincts look: firelight low, moonlight high.
const arenaTint: Record<InstinctArena | 'default', string> = {
  default: 'radial-gradient(ellipse at 50% 100%, rgba(255, 91, 31, 0.22), transparent 58%)',
  clearing: 'radial-gradient(ellipse at 50% 96%, rgba(255, 177, 59, 0.16), transparent 55%)',
  canopy: 'radial-gradient(circle at 50% 10%, rgba(255, 177, 59, 0.14), transparent 55%)',
  riverbank: 'radial-gradient(ellipse at 50% 90%, rgba(76, 201, 240, 0.12), transparent 52%)',
  forestFloor: 'radial-gradient(ellipse at 40% 96%, rgba(226, 58, 46, 0.18), transparent 55%)',
  nightCanopy: 'radial-gradient(circle at 50% 18%, rgba(170, 190, 255, 0.08), transparent 48%)',
};

const usePrefersReducedMotion = () => {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mediaQuery.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, []);
  return reduced;
};

const useLowPowerEnvironment = () => {
  const [lowPower, setLowPower] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saveData =
      typeof navigator !== 'undefined' &&
      Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    setLowPower(saveData);
  }, []);
  return lowPower;
};

const useCoarsePointer = () => {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    setCoarse(window.matchMedia('(pointer: coarse)').matches);
  }, []);
  return coarse;
};

export const JungleBackground = ({
  variant = 'default',
  intensity = 'medium',
  mist = true,
  rain = false,
  particles = true,
  animalEyes = true,
  performanceTier = 'neutral',
  className = '',
}: JungleBackgroundProps) => {
  const { theme } = useTheme();
  const jungleTheme = theme as JungleThemeConfig;
  const { overlays } = jungleVisualFallbacks;
  const reducedMotion = usePrefersReducedMotion();
  const lowPower = useLowPowerEnvironment();

  // Phones keep the light decor (eyes, a few embers); only Save-Data or Reduced Motion turns it off.
  const showDecor = !reducedMotion && !lowPower && intensity !== 'low';
  const touchDevice = useCoarsePointer();
  const mistOpacity =
    performanceTier === 'miss' ? 0.22 : performanceTier === 'combo' ? 0.14 : performanceTier === 'apex' ? 0.1 : 0.16;
  const emberBase = touchDevice ? 6 : 12;
  const particleCount = !showDecor || !particles ? 0 : intensity === 'high' ? emberBase + 4 : emberBase;
  const lightBoost = performanceTier === 'combo' || performanceTier === 'apex' ? 0.08 : 0;

  const particleSeeds = useMemo(
    () =>
      Array.from({ length: particleCount }, (_, index) => ({
        id: index,
        left: `${4 + ((index * 23) % 92)}%`,
        delay: `${(index * 1.3) % 11}s`,
        duration: `${10 + (index % 5) * 2.5}s`,
        size: 3 + (index % 4) * 1.5,
        drift: `${((index % 5) - 2) * 14}px`,
      })),
    [particleCount],
  );

  const eyeColor = performanceTier === 'miss' ? '#E23A2E' : '#FFB13B';
  const eyeGlow = performanceTier === 'miss' ? 'rgba(226, 58, 46, 0.7)' : 'rgba(255, 177, 59, 0.75)';
  const eyeOpacity = performanceTier === 'miss' ? 0.35 : performanceTier === 'neutral' ? 0.55 : 0.8;
  const showRake = showDecor && (intensity === 'high' || performanceTier === 'combo' || performanceTier === 'apex' || variant === 'default');

  return (
    <div className={`absolute inset-0 overflow-hidden pointer-events-none ${className}`} aria-hidden="true" data-backdrop="primal">
      <div className={`absolute inset-0 ${jungleTheme.background.gradient}`} />
      <div className="absolute inset-0" style={{ backgroundImage: arenaTint[variant], opacity: 0.95 }} />

      {/* Firelight: a slow breath of warm light from below. */}
      <div
        className="absolute left-1/2 bottom-[-30%] h-[70%] w-[140%] -translate-x-1/2"
        style={{
          background: `radial-gradient(ellipse at 50% 60%, rgba(255, 91, 31, ${0.2 + lightBoost}), rgba(255, 177, 59, 0.06) 45%, transparent 70%)`,
          animation: showDecor ? 'primal-breathe 7s ease-in-out infinite' : undefined,
          transformOrigin: '50% 100%',
        }}
      />

      {/* Wilderness edge: the old foliage art, darkened to silhouettes. */}
      <div
        className="absolute top-0 left-0 right-0 h-48 bg-repeat-x"
        style={{
          backgroundImage: `${overlays.top}, url(${jungleTheme.background.overlay.top})`,
          backgroundSize: 'auto 100%',
          filter: 'brightness(0.32) sepia(0.7) saturate(0.6)',
          opacity: 0.8,
          animation: showDecor ? 'leaf-sway 14s ease-in-out infinite' : undefined,
        }}
      />
      <div
        className="absolute top-0 left-0 bottom-0 w-40 bg-repeat-y"
        style={{
          backgroundImage: `${overlays.left}, url(${jungleTheme.background.overlay.left})`,
          backgroundSize: '100% auto',
          filter: 'brightness(0.28) sepia(0.7) saturate(0.6)',
          opacity: 0.7,
        }}
      />
      <div
        className="absolute top-0 right-0 bottom-0 w-40 bg-repeat-y"
        style={{
          backgroundImage: `${overlays.right}, url(${jungleTheme.background.overlay.right})`,
          backgroundSize: '100% auto',
          filter: 'brightness(0.28) sepia(0.7) saturate(0.6)',
          opacity: 0.7,
        }}
      />

      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 35%, rgba(0,0,0,${0.55 - lightBoost}) 100%)`,
        }}
      />

      {mist && (
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(242,232,213,0.02), rgba(255,177,59,0.05), rgba(242,232,213,0.02))',
            opacity: mistOpacity,
            animation: showDecor ? 'mist-drift 18s ease-in-out infinite' : undefined,
          }}
        />
      )}

      {rain && showDecor && (
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(185deg, transparent 0, transparent 10px, rgba(242,232,213,0.08) 11px, transparent 14px)',
            backgroundSize: '24px 48px',
            animation: 'mist-drift 8s linear infinite',
          }}
        />
      )}

      {/* Embers rising out of the dark. */}
      {particleSeeds.map(seed => (
        <span
          key={seed.id}
          className="primal-ember"
          data-testid="primal-ember"
          style={{
            left: seed.left,
            width: seed.size,
            height: seed.size,
            ['--ember-drift' as string]: seed.drift,
            animation: `ember-rise ${seed.duration} linear ${seed.delay} infinite`,
          } as CSSProperties}
        />
      ))}

      {showRake && <div className="primal-claw-rake" style={{ animation: 'claw-rake 11s ease-out 3s infinite' }} />}

      {animalEyes && (
        <>
          <PredatorEyes
            size={14}
            color={eyeColor}
            glow={eyeGlow}
            opacity={eyeOpacity}
            blinkSeconds={showDecor ? 7 : 0}
            glanceSeconds={showDecor ? 13 : 0}
            style={{ left: '12%', top: '30%' }}
          />
          <PredatorEyes
            size={10}
            color={eyeColor}
            glow={eyeGlow}
            opacity={eyeOpacity * 0.75}
            blinkSeconds={showDecor ? 9 : 0}
            delaySeconds={1.4}
            style={{ right: '16%', top: '52%' }}
          />
          {intensity !== 'low' && (
            <PredatorEyes
              size={7}
              color={eyeColor}
              glow={eyeGlow}
              opacity={eyeOpacity * 0.55}
              blinkSeconds={showDecor ? 11 : 0}
              delaySeconds={3.1}
              style={{ left: '62%', top: '16%' }}
            />
          )}
        </>
      )}
    </div>
  );
};

