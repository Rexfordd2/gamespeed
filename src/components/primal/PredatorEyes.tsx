import type { CSSProperties } from 'react';

interface PredatorEyesProps {
  /** Width of one eye in px. Height and gap scale from it. */
  size?: number;
  color?: string;
  glow?: string;
  /** Seconds per blink cycle; 0 turns blinking off. */
  blinkSeconds?: number;
  /** Seconds per slow look-around; 0 keeps the eyes still. */
  glanceSeconds?: number;
  delaySeconds?: number;
  opacity?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * A pair of glowing predator eyes. Decorative only (aria-hidden). All motion is CSS
 * transform, and the Reduced Motion rule in index.css stops it.
 */
export const PredatorEyes = ({
  size = 16,
  color = '#FFB13B',
  glow = 'rgba(255, 177, 59, 0.75)',
  blinkSeconds = 7,
  glanceSeconds = 0,
  delaySeconds = 0,
  opacity = 1,
  className = '',
  style,
}: PredatorEyesProps) => {
  const vars = {
    '--eye-w': `${size}px`,
    '--eye-h': `${Math.round(size * 0.42)}px`,
    '--eye-gap': `${Math.round(size * 0.78)}px`,
    '--eye-color': color,
    '--eye-glow': glow,
  } as CSSProperties;
  const eyeAnimation = blinkSeconds > 0 ? `predator-blink ${blinkSeconds}s ease-in-out ${delaySeconds}s infinite` : undefined;

  return (
    <span
      aria-hidden="true"
      data-testid="predator-eyes"
      className={`primal-eyes ${className}`}
      style={{
        ...vars,
        opacity,
        animation: glanceSeconds > 0 ? `predator-glance ${glanceSeconds}s ease-in-out ${delaySeconds}s infinite` : undefined,
        ...style,
      }}
    >
      <span className="primal-eye" style={{ animation: eyeAnimation }} />
      <span className="primal-eye" style={{ animation: eyeAnimation }} />
    </span>
  );
};
