import { afterEach, describe, expect, it } from 'vitest';
import {
  BODY_CONTROL_STORAGE_KEY,
  bodyModeAccess,
  loadBodyControlSettings,
  normalizeBodyControlSettings,
  resolveInputMethodForRound,
  saveBodyControlSettings,
} from '../utils/ageGate';

describe('age step for camera modes', () => {
  afterEach(() => localStorage.removeItem(BODY_CONTROL_STORAGE_KEY));

  it('lets only players 18 or over into body control for the beta', () => {
    expect(bodyModeAccess('18plus').allowed).toBe(true);
    expect(bodyModeAccess('13to17')).toMatchObject({ allowed: false, reason: 'under_18' });
    expect(bodyModeAccess('under13')).toMatchObject({ allowed: false, reason: 'under_18' });
    expect(bodyModeAccess(null)).toMatchObject({ allowed: false, reason: 'age_unknown' });
  });

  it('never keeps a body choice without an adult age group', () => {
    expect(normalizeBodyControlSettings({ inputMethod: 'body', ageGroup: '13to17' }).inputMethod).toBe('touch');
    expect(normalizeBodyControlSettings({ inputMethod: 'body' }).inputMethod).toBe('touch');
    expect(normalizeBodyControlSettings({ inputMethod: 'body', ageGroup: '18plus' }).inputMethod).toBe('body');
    expect(normalizeBodyControlSettings('junk')).toEqual({ inputMethod: 'touch', ageGroup: null, sensitivity: 'medium' });
  });

  it('saves and loads the choice on this device', () => {
    saveBodyControlSettings({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'high' });
    expect(loadBodyControlSettings()).toEqual({ inputMethod: 'body', ageGroup: '18plus', sensitivity: 'high' });
    localStorage.setItem(BODY_CONTROL_STORAGE_KEY, '{not json');
    expect(loadBodyControlSettings().inputMethod).toBe('touch');
  });

  it('uses body control only for Swipe Strike, with the switch on, for adults', () => {
    const adultBody = { inputMethod: 'body' as const, ageGroup: '18plus' as const, sensitivity: 'medium' as const };
    expect(resolveInputMethodForRound('swipeStrike', adultBody, true)).toBe('body');
    expect(resolveInputMethodForRound('swipeStrike', adultBody, false)).toBe('touch');
    expect(resolveInputMethodForRound('quickTap', adultBody, true)).toBe('touch');
    expect(resolveInputMethodForRound('swipeStrike', { ...adultBody, ageGroup: '13to17' }, true)).toBe('touch');
    expect(resolveInputMethodForRound('swipeStrike', { ...adultBody, inputMethod: 'touch' }, true)).toBe('touch');
  });
});
