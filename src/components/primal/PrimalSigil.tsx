import { useState } from 'react';
import type { CSSProperties } from 'react';
import { GameModeType } from '../../types/game';
import { getModeIconVisual } from '../../config/modeManifest';
import { getAnimalInstinct } from '../../config/animalInstincts';
import { resolveSemanticAccent } from '../../config/designTokens';

interface PrimalSigilProps {
  mode: GameModeType;
  size?: number;
  className?: string;
}

/**
 * An instinct's animal mark inside a slowly turning ring with a breathing glow.
 * Decorative: the instinct's name is always written next to it.
 */
export const PrimalSigil = ({ mode, size = 64, className = '' }: PrimalSigilProps) => {
  const { path, glyph } = getModeIconVisual(mode);
  const instinct = getAnimalInstinct(mode);
  const accent = instinct.accent === 'green' ? '#FFB13B' : resolveSemanticAccent(instinct.accent);
  const [failed, setFailed] = useState(false);

  return (
    <span
      aria-hidden="true"
      data-testid="primal-sigil"
      className={`primal-sigil ${className}`}
      style={
        {
          width: size,
          height: size,
          background: 'radial-gradient(circle at 50% 40%, rgba(40, 20, 10, 0.95), rgba(6, 3, 2, 0.98))',
          border: `1px solid ${accent}66`,
          '--sigil-color': accent,
          '--sigil-glow': `${accent}55`,
        } as CSSProperties
      }
    >
      {path && !failed ? (
        <img
          src={path}
          alt=""
          className="h-[72%] w-[72%] object-contain"
          style={{ filter: 'sepia(0.55) saturate(1.4) hue-rotate(-18deg) brightness(1.08)' }}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="font-display text-xl font-black" style={{ color: accent }}>
          {glyph}
        </span>
      )}
    </span>
  );
};
