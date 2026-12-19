import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useNotificationPreferences } from '../useNotificationPreferences';
import { createDefaultNotificationPreferences } from '@/lib/notificationPreferences';

describe('useNotificationPreferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  // -------------------------------------------------------------------------
  // 1. Initial state reflects loaded preferences (defaults in test env)
  // -------------------------------------------------------------------------
  it('initialises with default preferences when localStorage is empty', () => {
    const { result } = renderHook(() => useNotificationPreferences());
    const defaults = createDefaultNotificationPreferences();
    expect(result.current.prefs).toEqual(defaults);
  });

  // -------------------------------------------------------------------------
  // 2. setPreference disables one channel independently
  // -------------------------------------------------------------------------
  it('disables email for payout_success while leaving in_app enabled', () => {
    const { result } = renderHook(() => useNotificationPreferences());

    act(() => {
      result.current.setPreference('payout_success', 'email', false);
    });

    expect(result.current.isEnabled('payout_success', 'email')).toBe(false);
    expect(result.current.isEnabled('payout_success', 'in_app')).toBe(true);
    expect(result.current.isEnabled('payout_success', 'push')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 3. isMandatory returns correct values
  // -------------------------------------------------------------------------
  it('isMandatory returns true for risk_warning', () => {
    const { result } = renderHook(() => useNotificationPreferences());
    expect(result.current.isMandatory('risk_warning')).toBe(true);
  });

  it('isMandatory returns false for payout_success', () => {
    const { result } = renderHook(() => useNotificationPreferences());
    expect(result.current.isMandatory('payout_success')).toBe(false);
  });

  it('isMandatory returns false for tx_submit', () => {
    const { result } = renderHook(() => useNotificationPreferences());
    expect(result.current.isMandatory('tx_submit')).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 4. Setting mandatory event preference has no effect
  // -------------------------------------------------------------------------
  it('isEnabled for risk_warning/push stays true after setPreference attempts to disable it', () => {
    const { result } = renderHook(() => useNotificationPreferences());

    act(() => {
      result.current.setPreference('risk_warning', 'push', false);
    });

    expect(result.current.isEnabled('risk_warning', 'push')).toBe(true);
    expect(result.current.isEnabled('risk_warning', 'email')).toBe(true);
    expect(result.current.isEnabled('risk_warning', 'in_app')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Bonus: preferences persist to localStorage on update
  // -------------------------------------------------------------------------
  it('persists changed preference to localStorage', () => {
    const { result } = renderHook(() => useNotificationPreferences());

    act(() => {
      result.current.setPreference('tx_confirm', 'push', false);
    });

    const stored = localStorage.getItem('stellar_notification_preferences');
    expect(stored).not.toBeNull();
    const parsed = JSON.parse(stored!);
    expect(parsed.events['tx_confirm']['push']).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Bonus: re-enabling a disabled channel works
  // -------------------------------------------------------------------------
  it('can re-enable a previously disabled channel', () => {
    const { result } = renderHook(() => useNotificationPreferences());

    act(() => {
      result.current.setPreference('payout_fail', 'email', false);
    });
    expect(result.current.isEnabled('payout_fail', 'email')).toBe(false);

    act(() => {
      result.current.setPreference('payout_fail', 'email', true);
    });
    expect(result.current.isEnabled('payout_fail', 'email')).toBe(true);
  });
});
