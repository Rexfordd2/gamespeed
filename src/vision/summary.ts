import type { SportType } from '../config/sports';
import { VISION_DRILL_BY_ID } from './drills';
import { isScoredOutcome, type TrialOutcome, type VisionDrillId, type VisionInput, type VisionLevel, type VisionProgramId } from './types';

export interface DrillBreakdown {
  drill: VisionDrillId;
  name: string;
  trials: number;
  points: number;
  percent: number;
}

export interface VisionSummary {
  trials: number;
  points: number;
  /** Points as a share of the 100 available per ball, 0 to 100. */
  percent: number;
  perfect: number;
  /** Timing drills: average size of the timing error, and which way it leans. */
  timing: { count: number; meanAbsMs: number; meanMs: number; tendency: 'early' | 'late' | 'on time' } | null;
  reads: { correct: number; of: number; meanLeadMs: number | null } | null;
  blackout: { meanCm: number; count: number } | null;
  decisions: { goodSwings: number; goodLeaves: number; chased: number; missed: number } | null;
  tracking: { found: number; of: number } | null;
  byDrill: DrillBreakdown[];
  /** The one line to read first. */
  headline: string;
}

const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

export const summarizeVision = (outcomes: readonly TrialOutcome[]): VisionSummary => {
  const scored = outcomes.filter(isScoredOutcome);
  const points = scored.reduce((sum, outcome) => sum + outcome.points, 0);
  const percent = scored.length ? Math.round(points / scored.length) : 0;
  const timingOutcomes = scored.filter(
    outcome => (outcome.drill === 'incoming' || outcome.drill === 'riseDrop') && outcome.timingErrorMs !== undefined && outcome.status !== 'wrong' && outcome.status !== 'offTarget',
  );
  const timingErrors = timingOutcomes.map(outcome => outcome.timingErrorMs as number);
  const meanMs = Math.round(mean(timingErrors));
  const timing = timingErrors.length
    ? {
        count: timingErrors.length,
        meanAbsMs: Math.round(mean(timingErrors.map(Math.abs))),
        meanMs,
        tendency: (Math.abs(meanMs) < 40 ? 'on time' : meanMs < 0 ? 'early' : 'late') as 'early' | 'late' | 'on time',
      }
    : null;
  const readOutcomes = scored.filter(outcome =>
    outcome.drill === 'bigCurve' || outcome.drill === 'firstToArrive' || (outcome.drill === 'blackout' && outcome.spatialErrorCm === undefined),
  );
  const leads = readOutcomes.filter(outcome => outcome.status === 'correct' && outcome.leadMs !== undefined).map(outcome => outcome.leadMs as number);
  const reads = readOutcomes.length
    ? {
        correct: readOutcomes.filter(outcome => outcome.status === 'correct').length,
        of: readOutcomes.length,
        meanLeadMs: leads.length ? Math.round(mean(leads)) : null,
      }
    : null;
  const blackoutTaps = scored.filter(outcome => outcome.spatialErrorCm !== undefined).map(outcome => outcome.spatialErrorCm as number);
  const blackout = blackoutTaps.length ? { meanCm: Math.round(mean(blackoutTaps)), count: blackoutTaps.length } : null;
  const swing = scored.filter(outcome => outcome.drill === 'swingTake');
  const decisions = swing.length
    ? {
        goodSwings: swing.filter(outcome => outcome.status === 'correct').length,
        goodLeaves: swing.filter(outcome => outcome.status === 'correctLeave').length,
        chased: swing.filter(outcome => outcome.status === 'chased').length,
        missed: swing.filter(outcome => outcome.status === 'missed').length,
      }
    : null;
  const tracker = scored.filter(outcome => outcome.drill === 'ballTracker');
  const tracking = tracker.length
    ? { found: tracker.reduce((sum, outcome) => sum + (outcome.found ?? 0), 0), of: tracker.reduce((sum, outcome) => sum + (outcome.of ?? 0), 0) }
    : null;
  const drills = Array.from(new Set(scored.map(outcome => outcome.drill)));
  const byDrill = drills.map(drill => {
    const mine = scored.filter(outcome => outcome.drill === drill);
    const drillPoints = mine.reduce((sum, outcome) => sum + outcome.points, 0);
    return {
      drill,
      name: VISION_DRILL_BY_ID[drill].name,
      trials: mine.length,
      points: drillPoints,
      percent: mine.length ? Math.round(drillPoints / mine.length) : 0,
    };
  });
  const headline = (() => {
    if (!scored.length) return 'No balls were scored.';
    if (timing && timing.tendency !== 'on time' && timing.count >= 3) {
      return `You were ${timing.tendency} by about ${Math.abs(timing.meanMs)} ms on average. ${timing.tendency === 'early' ? 'Let the ball come to you.' : 'Start your move a touch sooner.'}`;
    }
    if (decisions && decisions.chased >= 2) return `You chased ${decisions.chased} balls you could have left. Wait for the ball to show you where it is going.`;
    if (percent >= 85) return 'Sharp. Try the next level up.';
    if (percent >= 60) return 'Good read. One more set at this level will lock it in.';
    return 'Warm-up done. Try the Warm level until the timing feels easy.';
  })();
  return {
    trials: scored.length,
    points,
    percent,
    perfect: scored.filter(outcome => outcome.status === 'perfect').length,
    timing,
    reads,
    blackout,
    decisions,
    tracking,
    byDrill,
    headline,
  };
};

/** Bests stay on this device only. Body and touch bests are kept apart. */
export const VISION_BESTS_STORAGE_KEY = 'gamespeed:sport-vision:v1';

export interface VisionBest {
  bestPercent: number;
  plays: number;
  lastPercent: number;
}

export const visionBestKey = (sport: SportType, program: VisionProgramId, input: VisionInput, level: VisionLevel) =>
  `${sport}|${program}|${input}|${level}`;

const readBests = (): Record<string, VisionBest> => {
  try {
    const raw = localStorage.getItem(VISION_BESTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, VisionBest>) : {};
  } catch {
    return {};
  }
};

export const loadVisionBest = (key: string): VisionBest | null => readBests()[key] ?? null;

/** Records a finished set and says whether it beat the old best. */
export const recordVisionSet = (key: string, percent: number): { best: VisionBest; isNewBest: boolean } => {
  const bests = readBests();
  const previous = bests[key];
  const isNewBest = !previous || percent > previous.bestPercent;
  const best: VisionBest = {
    bestPercent: isNewBest ? percent : previous.bestPercent,
    plays: (previous?.plays ?? 0) + 1,
    lastPercent: percent,
  };
  bests[key] = best;
  try {
    localStorage.setItem(VISION_BESTS_STORAGE_KEY, JSON.stringify(bests));
  } catch {
    // Private mode or full storage: the set still shows its result.
  }
  return { best, isNewBest: isNewBest && (previous?.plays ?? 0) > 0 };
};
