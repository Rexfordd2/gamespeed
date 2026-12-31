import type { SportType } from '../config/sports';
import type { BallKind, MarkerColor } from './types';

/**
 * Sport balls drawn on a canvas, in code, so there are no image files to load
 * and every ball can spin and carry a colour marker. All original drawings.
 */

export const MARKER_FILL: Record<MarkerColor, string> = {
  red: '#ef4444',
  blue: '#3b82f6',
  green: '#22c55e',
  yellow: '#facc15',
};

export const MARKER_LABEL: Record<MarkerColor, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
};

const BASE_FILL: Record<BallKind, string> = {
  soccer: '#f8fafc',
  football: '#8b4513',
  volleyball: '#f8fafc',
  basketball: '#e07a2e',
  baseball: '#f8fafc',
  softball: '#e9f542',
  tennis: '#cde93a',
  pickleball: '#facc15',
  glove: '#dc2626',
};

export interface DrawBallOptions {
  spin: number;
  alpha?: number;
  marker?: MarkerColor;
  markerVisible?: boolean;
  /** Tracker targets and picks. */
  glow?: string | null;
}

const shade = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  const gradient = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gradient.addColorStop(0, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(0.6, 'rgba(255,255,255,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

const stitchCurve = (ctx: CanvasRenderingContext2D, r: number, spin: number, color: string) => {
  ctx.save();
  ctx.rotate(spin);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, r * 0.09);
  ctx.setLineDash([Math.max(1, r * 0.12), Math.max(1, r * 0.1)]);
  ctx.beginPath();
  ctx.arc(-r * 1.15, 0, r * 0.85, -0.9, 0.9);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(r * 1.15, 0, r * 0.85, Math.PI - 0.9, Math.PI + 0.9);
  ctx.stroke();
  ctx.restore();
};

const drawMarkerBand = (ctx: CanvasRenderingContext2D, r: number, spin: number, color: string) => {
  ctx.save();
  ctx.rotate(spin * 0.5);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, r * 0.32);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.62, r * 0.95 * Math.abs(Math.cos(spin)) + r * 0.08, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
};

export const drawBall = (
  ctx: CanvasRenderingContext2D,
  kind: BallKind,
  x: number,
  y: number,
  r: number,
  options: DrawBallOptions,
) => {
  const { spin, alpha = 1, marker, markerVisible = false, glow = null } = options;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (glow) {
    ctx.shadowColor = glow;
    ctx.shadowBlur = Math.max(12, r * 0.8);
  }
  const fill = kind === 'glove' && marker && markerVisible ? MARKER_FILL[marker] : BASE_FILL[kind];

  if (kind === 'football') {
    ctx.rotate(-0.5 + Math.sin(spin) * 0.08);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.35, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(1, r * 0.1);
    for (const end of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(end * r * 0.95, -r * 0.55);
      ctx.lineTo(end * r * 0.95, r * 0.55);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -Math.cos(spin) * r * 0.1);
    ctx.lineTo(r * 0.4, -Math.cos(spin) * r * 0.1);
    ctx.stroke();
    for (let lace = -2; lace <= 2; lace += 1) {
      ctx.beginPath();
      ctx.moveTo(lace * r * 0.15, -r * 0.2 - Math.cos(spin) * r * 0.1);
      ctx.lineTo(lace * r * 0.15, r * 0.05 - Math.cos(spin) * r * 0.1);
      ctx.stroke();
    }
    if (marker && markerVisible) {
      ctx.strokeStyle = MARKER_FILL[marker];
      ctx.lineWidth = Math.max(2, r * 0.25);
      ctx.beginPath();
      ctx.ellipse(r * 0.55, 0, r * 0.12, r * 0.7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (kind === 'glove') {
    ctx.rotate(Math.sin(spin) * 0.15);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.1, r * 0.95, r * 0.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-r * 0.85, r * 0.15, r * 0.32, r * 0.45, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-r * 0.6, r * 0.62, r * 1.2, r * 0.35);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.55);
    ctx.quadraticCurveTo(0, -r * 0.75, r * 0.5, -r * 0.55);
    ctx.stroke();
    shade(ctx, 0, -r * 0.1, r * 0.95);
    ctx.restore();
    return;
  }

  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  switch (kind) {
    case 'soccer': {
      ctx.fillStyle = '#111827';
      const pentagon = (cx: number, cy: number, size: number, angle: number) => {
        ctx.beginPath();
        for (let corner = 0; corner < 5; corner += 1) {
          const a = angle + (corner * 2 * Math.PI) / 5;
          const px = cx + Math.cos(a) * size;
          const py = cy + Math.sin(a) * size;
          if (corner === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      };
      pentagon(Math.sin(spin) * r * 0.2, 0, r * 0.32, spin);
      for (let k = 0; k < 5; k += 1) {
        const a = spin + (k * 2 * Math.PI) / 5;
        pentagon(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, r * 0.3, a + Math.PI);
      }
      break;
    }
    case 'basketball': {
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = Math.max(1, r * 0.07);
      ctx.rotate(spin);
      ctx.beginPath();
      ctx.moveTo(-r, 0);
      ctx.lineTo(r, 0);
      ctx.moveTo(0, -r);
      ctx.lineTo(0, r);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-r * 1.25, 0, r * 0.95, -0.8, 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 1.25, 0, r * 0.95, Math.PI - 0.8, Math.PI + 0.8);
      ctx.stroke();
      break;
    }
    case 'volleyball': {
      ctx.rotate(spin);
      const colors = ['#1d4ed8', '#facc15', '#f8fafc'];
      for (let panel = 0; panel < 3; panel += 1) {
        ctx.save();
        ctx.rotate((panel * 2 * Math.PI) / 3);
        ctx.fillStyle = colors[panel];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.6, -r * 0.3, r * 1.1, 0);
        ctx.quadraticCurveTo(r * 0.5, r * 0.5, 0, 0);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'baseball':
      stitchCurve(ctx, r, spin, '#dc2626');
      break;
    case 'softball':
      stitchCurve(ctx, r, spin, '#dc2626');
      break;
    case 'tennis': {
      ctx.rotate(spin);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(1, r * 0.1);
      ctx.beginPath();
      ctx.arc(-r * 1.1, 0, r * 0.8, -1, 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r * 1.1, 0, r * 0.8, Math.PI - 1, Math.PI + 1);
      ctx.stroke();
      break;
    }
    case 'pickleball': {
      ctx.rotate(spin);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let hole = 0; hole < 8; hole += 1) {
        const a = (hole * 2 * Math.PI) / 8;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default:
      break;
  }
  ctx.restore();
  if (marker && markerVisible) drawMarkerBand(ctx, r, spin, MARKER_FILL[marker]);
  shade(ctx, 0, 0, r);
  ctx.restore();
};

export interface SceneColors {
  sky: [string, string];
  floor: [string, string];
  lines: string;
}

/** Background colours per sport: a field, court or ring that gives a sense of distance. */
export const SCENE_COLORS: Record<SportType, SceneColors> = {
  soccer: { sky: ['#020617', '#0f2a3a'], floor: ['#14532d', '#052e16'], lines: 'rgba(255,255,255,0.18)' },
  football: { sky: ['#020617', '#1e293b'], floor: ['#166534', '#052e16'], lines: 'rgba(255,255,255,0.2)' },
  baseball_softball: { sky: ['#020617', '#172554'], floor: ['#3f6212', '#1a2e05'], lines: 'rgba(255,255,255,0.16)' },
  volleyball: { sky: ['#020617', '#1e1b4b'], floor: ['#9a3412', '#431407'], lines: 'rgba(255,255,255,0.22)' },
  basketball: { sky: ['#020617', '#1c1917'], floor: ['#a16207', '#422006'], lines: 'rgba(255,255,255,0.2)' },
  racquet: { sky: ['#020617', '#0c4a6e'], floor: ['#1e40af', '#172554'], lines: 'rgba(255,255,255,0.28)' },
  boxing: { sky: ['#0a0a0a', '#1f1f1f'], floor: ['#334155', '#0f172a'], lines: 'rgba(239,68,68,0.3)' },
};
