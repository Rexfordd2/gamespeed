import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBodyTrialRounds, BODY_TRIAL_VERSION } from '../input/bodyReactionTrials';
import {
  RANKED_CAMERA_APPROVED,
  UNVERIFIABLE_CLAIMS,
  comparePools,
  competitionPoolKey,
  poolProblems,
  proposedExpiry,
  validateRankedSubmission,
  type GameEvent,
  type RankedGameRules,
  type ServerAttemptFacts,
  type ValidationContext,
} from '../scoring/rankedCompetition';
import {
  GAMESPEED_RANKED_RULES,
  bodyReactionPool,
  bodyReactionRankedRules,
  bodySwipeStrikePool,
  proposedSeededRandom,
  reconstructBodyReaction,
  scanCheckPool,
  touchBenchmarkPool,
  touchSwipeStrikePool,
} from '../scoring/rankedGameRules';

const root = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const SEED = 'attempt-7f3c';
const START = 1_800_000_000_000;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function cleanBodyEvents(kind: 'simple' | 'choice'): GameEvent[] {
  const rounds = buildBodyTrialRounds(kind, proposedSeededRandom(`${BODY_TRIAL_VERSION}:${SEED}`));
  let t = 0;
  return rounds.map((round, index) => {
    t += round.delayMs + 450;
    return { t, kind: 'trial', index, payload: { status: 'valid', responseMs: 450, direction: round.cue } };
  });
}

const reviewed = (rules: RankedGameRules): RankedGameRules => ({
  ...rules,
  maxTrackingLossShare: 0.1,
  status: 'ready_for_review',
});

function attempt(rules: RankedGameRules, overrides: Partial<ServerAttemptFacts> = {}): ServerAttemptFacts {
  return {
    id: SEED,
    athleteId: 'user-1',
    gameSlug: rules.gameSlug,
    gameBuild: rules.gameBuild,
    rulesetId: rules.rulesetId,
    inputMethod: 'body_camera',
    difficulty: 'standard',
    cueModality: 'visual',
    status: 'pending',
    createdAtMs: START,
    expiresAtMs: proposedExpiry(START, rules),
    submissionNonce: 'n-1',
    ...overrides,
  };
}

function ctx(overrides: Partial<ValidationContext> = {}): ValidationContext {
  return {
    authUserId: 'user-1',
    adultConfirmedByServer: true,
    nowMs: START + 80_000,
    spentNonces: new Set(),
    rankedCameraApproved: false,
    ...overrides,
  };
}

describe('ranked camera stays off in GameSpeed', () => {
  it('is not approved and every rule is design only', () => {
    expect(RANKED_CAMERA_APPROVED).toBe(false);
    expect(GAMESPEED_RANKED_RULES.every(rules => rules.status === 'design_only')).toBe(true);
    expect(GAMESPEED_RANKED_RULES.every(rules => rules.maxTrackingLossShare === null)).toBe(true);
  });

  it('production code does not import the design modules', () => {
    const files = walk(resolve(root, 'src')).filter(
      path => /\.(ts|tsx)$/.test(path) && !path.includes(`${join('src', 'tests')}`) && !path.includes(join('src', 'scoring')),
    );
    for (const path of files) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/scoring\/ranked/);
    }
  });

  it('round history is still the client-written practice table, unchanged', () => {
    const sync = read('src/utils/roundSync.ts');
    expect(sync).toContain("from('user_rounds')");
    expect(sync).not.toMatch(/ranked/i);
    expect(read('supabase/user_rounds.sql')).not.toMatch(/ranked/i);
  });

  it('the draft migration sits outside the supabase folder', () => {
    expect(readdirSync(resolve(root, 'supabase')).some(name => name.includes('ranked'))).toBe(false);
    const drafts = readdirSync(resolve(root, 'docs/scoring/draft-migrations'));
    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every(name => name.endsWith('.sql.draft') || name.endsWith('.md'))).toBe(true);
    expect(existsSync(resolve(root, 'docs/scoring/ranked-camera-competition.md'))).toBe(true);
  });

  it('the shared taxonomy file matches the Vanta copy byte for byte when both are present', () => {
    const vanta = resolve(root, '../vanta/src/lib/arena/ranked-competition.ts');
    if (!existsSync(vanta)) return;
    expect(read('src/scoring/rankedCompetition.ts')).toBe(readFileSync(vanta, 'utf8'));
  });
});

describe('GameSpeed separation', () => {
  it('body and touch Reaction Benchmark never share a board', () => {
    const result = comparePools(bodyReactionPool('simple'), touchBenchmarkPool());
    expect(result.comparable).toBe(false);
    expect(result.differences).toEqual(expect.arrayContaining(['inputMethod', 'measurementClass']));
  });

  it('simple and choice trials are separate', () => {
    expect(comparePools(bodyReactionPool('simple'), bodyReactionPool('choice')).comparable).toBe(false);
  });

  it('each cue style is separate', () => {
    expect(comparePools(bodyReactionPool('choice', 'visual'), bodyReactionPool('choice', 'soundOnly')).differences).toContain(
      'cueModality',
    );
    expect(competitionPoolKey(bodyReactionPool('choice', 'soundAndVisual'))).toContain('q=visual_audio');
  });

  it('body and touch Swipe Strike never share a board', () => {
    expect(comparePools(bodySwipeStrikePool(), touchSwipeStrikePool()).comparable).toBe(false);
  });

  it('Scan Check is a head camera pool apart from body trials', () => {
    expect(poolProblems(scanCheckPool())).toEqual([]);
    expect(comparePools(scanCheckPool(), bodyReactionPool('choice')).differences).toContain('inputMethod');
  });
});

describe('Body Reaction Benchmark reconstruction (proposal)', () => {
  it('rebuilds the median from server-seeded rounds', () => {
    const rebuilt = reconstructBodyReaction(SEED, cleanBodyEvents('choice'), 'choice');
    expect(rebuilt).toMatchObject({ ok: true, score: 450 });
  });

  it('refuses a choice answer in the wrong direction marked valid', () => {
    const events = cleanBodyEvents('choice');
    const first = events[0]!.payload as { direction: string };
    events[0] = { ...events[0]!, payload: { ...first, direction: first.direction === 'left' ? 'right' : 'left' } };
    expect(reconstructBodyReaction(SEED, events, 'choice')).toEqual({ ok: false, reason: 'bad_round' });
  });

  it('refuses rounds reported before their cue could have shown', () => {
    const events = cleanBodyEvents('simple').map((event, index) => ({ ...event, t: index }));
    expect(reconstructBodyReaction(SEED, events, 'simple')).toEqual({ ok: false, reason: 'too_fast' });
  });

  it('a valid body run is still practice, with the unverifiable claims attached', () => {
    const rules = reviewed(bodyReactionRankedRules('choice'));
    const result = validateRankedSubmission(ctx(), attempt(rules), {
      attemptId: SEED,
      nonce: 'n-1',
      inputMethod: 'body_camera',
      events: cleanBodyEvents('choice'),
      tracking: { observedMs: 40_000, lostMs: 0 },
    }, rules);
    expect(result.ok && result.tier).toBe('practice');
    expect(result.ok && result.unverifiable).toEqual(UNVERIFIABLE_CLAIMS);
  });

  it('a replayed nonce is refused', () => {
    const rules = reviewed(bodyReactionRankedRules('simple'));
    const result = validateRankedSubmission(ctx({ spentNonces: new Set(['n-1']) }), attempt(rules), {
      attemptId: SEED,
      nonce: 'n-1',
      inputMethod: 'body_camera',
      events: cleanBodyEvents('simple'),
      tracking: { observedMs: 40_000, lostMs: 0 },
    }, rules);
    expect(result.ok === false && result.reasons).toContain('duplicate_submission');
  });
});
