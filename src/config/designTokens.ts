/**
 * Semantic color and surface tokens. The 2027-01 primal instincts refresh moved the
 * surfaces from rainforest green to obsidian night and firelight. Key names stay the
 * same so existing screens pick up the new look. Green stays the "hit" color.
 */

export const forestColors = {
  nearBlack: '#050302',
  deepJungle: '#0C0705',
  darkCanopy: '#1A0E08',
  forest: '#2A1409',
} as const;

export const primalColors = {
  ember: '#FF5B1F',
  fang: '#FFB13B',
  blood: '#E23A2E',
} as const;

export const performanceColors = {
  green: '#52F28C',
  bioluminescent: '#96FF66',
  amber: '#E8A43A',
  danger: '#EF4444',
  cognition: '#4CC9F0',
  bone: '#F2E8D5',
} as const;

export type SemanticAccent = 'green' | 'amber' | 'red' | 'blue';

export const semanticAccentMap: Record<SemanticAccent, string> = {
  green: performanceColors.green,
  amber: performanceColors.amber,
  red: performanceColors.danger,
  blue: performanceColors.cognition,
};

export const designTokens = {
  colors: {
    ...forestColors,
    ...performanceColors,
    ...primalColors,
    text: performanceColors.bone,
    textMuted: 'rgba(242, 232, 213, 0.74)',
    panel: 'rgba(18, 10, 7, 0.82)',
    panelBorder: 'rgba(255, 177, 59, 0.28)',
  },
  fonts: {
    display: '"Barlow Condensed", "Arial Narrow", Impact, sans-serif',
    body: 'Inter, system-ui, Avenir, Helvetica, Arial, sans-serif',
  },
} as const;

export const resolveSemanticAccent = (accent: SemanticAccent) => semanticAccentMap[accent];
