import type { AgeGroup, BodyControlSettings, InputMethod } from '../types/game';
import { isBodyMode } from '../input/bodyModes';

/**
 * Age step for camera modes.
 *
 * GameSpeed has no age step today, so camera modes ask for an age group on this
 * device before they open. For the beta, body control is for adults only, the
 * same rule as Vanta's live movement games. It is self-reported and kept on this
 * device; a profile-level age step would need a database change.
 */

export const BODY_CONTROL_STORAGE_KEY = 'gamespeed:body-control:v1';

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  under13: 'Under 13',
  '13to17': '13 to 17',
  '18plus': '18 or over',
};

export const DEFAULT_BODY_CONTROL_SETTINGS: BodyControlSettings = {
  inputMethod: 'touch',
  ageGroup: null,
  sensitivity: 'medium',
};

const AGE_GROUPS: AgeGroup[] = ['under13', '13to17', '18plus'];
const INPUT_METHODS: InputMethod[] = ['touch', 'body'];
const SENSITIVITIES: BodyControlSettings['sensitivity'][] = ['low', 'medium', 'high'];

export const isAgeGroup = (value: unknown): value is AgeGroup =>
  typeof value === 'string' && AGE_GROUPS.includes(value as AgeGroup);

export const isInputMethod = (value: unknown): value is InputMethod =>
  typeof value === 'string' && INPUT_METHODS.includes(value as InputMethod);

export type BodyModeAccess =
  | { allowed: true }
  | { allowed: false; reason: 'age_unknown' | 'under_18'; message: string };

export const bodyModeAccess = (ageGroup: AgeGroup | null | undefined): BodyModeAccess => {
  if (ageGroup === '18plus') return { allowed: true };
  if (!ageGroup) {
    return {
      allowed: false,
      reason: 'age_unknown',
      message: 'Pick your age group first. Body control is in beta for players 18 or over.',
    };
  }
  return {
    allowed: false,
    reason: 'under_18',
    message: 'Body control is in beta for players 18 or over for now. Touch play is ready.',
  };
};

/**
 * Once an under-18 age group has been picked on this device, the age step stays
 * under 18: the adult option can't be chosen afterwards. Moving between the two
 * under-18 groups is fine. This is a device-level latch, not proof of age; a
 * profile-level age check still needs a database change.
 */
export const canChooseAgeGroup = (
  current: AgeGroup | null | undefined,
  next: AgeGroup,
): boolean => !(next === '18plus' && (current === 'under13' || current === '13to17'));

export const normalizeBodyControlSettings = (value: unknown): BodyControlSettings => {
  if (typeof value !== 'object' || value === null) return { ...DEFAULT_BODY_CONTROL_SETTINGS };
  const raw = value as Partial<BodyControlSettings>;
  const ageGroup = isAgeGroup(raw.ageGroup) ? raw.ageGroup : null;
  const requested = isInputMethod(raw.inputMethod) ? raw.inputMethod : 'touch';
  return {
    ageGroup,
    // A saved "body" choice never outlives a failed age check.
    inputMethod: requested === 'body' && bodyModeAccess(ageGroup).allowed ? 'body' : 'touch',
    sensitivity: SENSITIVITIES.includes(raw.sensitivity as BodyControlSettings['sensitivity'])
      ? (raw.sensitivity as BodyControlSettings['sensitivity'])
      : 'medium',
  };
};

export const loadBodyControlSettings = (): BodyControlSettings => {
  try {
    const raw = localStorage.getItem(BODY_CONTROL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BODY_CONTROL_SETTINGS };
    return normalizeBodyControlSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_BODY_CONTROL_SETTINGS };
  }
};

export const saveBodyControlSettings = (settings: BodyControlSettings): void => {
  try {
    localStorage.setItem(
      BODY_CONTROL_STORAGE_KEY,
      JSON.stringify(normalizeBodyControlSettings(settings)),
    );
  } catch {
    // Storage can be full or blocked in private mode; the choice just isn't kept.
  }
};

/**
 * The input a round should actually use. Body control only applies to Swipe
 * Strike, only when the switch is on, and only for an adult age group.
 */
export const resolveInputMethodForRound = (
  mode: string,
  settings: BodyControlSettings,
  enabled: boolean,
): InputMethod => {
  if (!enabled || !isBodyMode(mode)) return 'touch';
  if (settings.inputMethod !== 'body') return 'touch';
  return bodyModeAccess(settings.ageGroup).allowed ? 'body' : 'touch';
};
