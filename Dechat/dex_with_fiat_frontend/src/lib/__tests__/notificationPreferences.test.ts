import { beforeEach, describe, expect, it } from 'vitest';
import {
  createDefaultNotificationPreferences,
  isNotificationEnabled,
  setNotificationPreference,
  persistNotificationPreferences,
  loadNotificationPreferences,
  migrateNotificationPreferences,
  MANDATORY_NOTIFICATION_EVENTS,
  NOTIFICATION_PREFERENCES_VERSION,
  type NotificationPreferences,
  type NotificationEventType,
  type NotificationChannel,
} from '../notificationPreferences';

// ---------------------------------------------------------------------------
// 1. Defaults
// ---------------------------------------------------------------------------
describe('createDefaultNotificationPreferences', () => {
  it('enables all channels for all event types', () => {
    const prefs = createDefaultNotificationPreferences();
    const eventTypes: NotificationEventType[] = [
      'tx_submit',
      'tx_confirm',
      'payout_pending',
      'payout_success',
      'payout_fail',
      'payout_cancelled',
      'risk_warning',
    ];
    const channels: NotificationChannel[] = ['in_app', 'email', 'push'];
    for (const eventType of eventTypes) {
      for (const channel of channels) {
        expect(prefs.events[eventType][channel]).toBe(true);
      }
    }
  });

  it('sets version to NOTIFICATION_PREFERENCES_VERSION', () => {
    const prefs = createDefaultNotificationPreferences();
    expect(prefs.version).toBe(NOTIFICATION_PREFERENCES_VERSION);
  });
});

// ---------------------------------------------------------------------------
// 2. Mandatory override
// ---------------------------------------------------------------------------
describe('isNotificationEnabled — mandatory override', () => {
  it('always returns true for risk_warning even when pref is explicitly false', () => {
    const prefs = createDefaultNotificationPreferences();
    // Directly mutate to simulate a corrupted or adversarial stored preference.
    (prefs.events['risk_warning'] as Record<string, boolean>)['push'] = false;
    (prefs.events['risk_warning'] as Record<string, boolean>)['email'] = false;
    (prefs.events['risk_warning'] as Record<string, boolean>)['in_app'] = false;

    expect(isNotificationEnabled(prefs, 'risk_warning', 'push')).toBe(true);
    expect(isNotificationEnabled(prefs, 'risk_warning', 'email')).toBe(true);
    expect(isNotificationEnabled(prefs, 'risk_warning', 'in_app')).toBe(true);
  });

  it('respects stored preference for non-mandatory events', () => {
    const prefs = createDefaultNotificationPreferences();
    const updated = setNotificationPreference(prefs, 'payout_success', 'email', false);
    expect(isNotificationEnabled(updated, 'payout_success', 'email')).toBe(false);
    expect(isNotificationEnabled(updated, 'payout_success', 'in_app')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. setNotificationPreference is immutable
// ---------------------------------------------------------------------------
describe('setNotificationPreference — immutability', () => {
  it('returns a new object without mutating the original', () => {
    const original = createDefaultNotificationPreferences();
    const updated = setNotificationPreference(original, 'tx_submit', 'push', false);

    expect(updated).not.toBe(original);
    expect(updated.events).not.toBe(original.events);
    expect(updated.events['tx_submit']).not.toBe(original.events['tx_submit']);
    // Original is unchanged.
    expect(original.events['tx_submit']['push']).toBe(true);
    // Updated reflects the change.
    expect(updated.events['tx_submit']['push']).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 4. setNotificationPreference ignores mandatory events
// ---------------------------------------------------------------------------
describe('setNotificationPreference — mandatory guard', () => {
  it('returns the same object reference for risk_warning', () => {
    const prefs = createDefaultNotificationPreferences();
    const result = setNotificationPreference(prefs, 'risk_warning', 'push', false);
    expect(result).toBe(prefs);
  });

  it('leaves risk_warning channels unchanged after attempted disable', () => {
    const prefs = createDefaultNotificationPreferences();
    setNotificationPreference(prefs, 'risk_warning', 'email', false);
    expect(prefs.events['risk_warning']['email']).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 5. Persistence round-trip
// ---------------------------------------------------------------------------
describe('persistNotificationPreferences / loadNotificationPreferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('round-trips preferences through localStorage', () => {
    const original = createDefaultNotificationPreferences();
    const modified = setNotificationPreference(original, 'payout_pending', 'email', false);

    persistNotificationPreferences(modified);
    const loaded = loadNotificationPreferences();

    expect(loaded.version).toBe(modified.version);
    expect(loaded.events['payout_pending']['email']).toBe(false);
    expect(loaded.events['payout_pending']['in_app']).toBe(true);
  });

  it('returns defaults when localStorage is empty', () => {
    const loaded = loadNotificationPreferences();
    const defaults = createDefaultNotificationPreferences();
    expect(loaded).toEqual(defaults);
  });
});

// ---------------------------------------------------------------------------
// 6. Migration: missing version
// ---------------------------------------------------------------------------
describe('migrateNotificationPreferences — missing version', () => {
  it('returns safe defaults for an empty object', () => {
    const result = migrateNotificationPreferences({});
    const defaults = createDefaultNotificationPreferences();
    expect(result).toEqual(defaults);
  });

  it('returns safe defaults when version is 0', () => {
    const result = migrateNotificationPreferences({ version: 0 });
    const defaults = createDefaultNotificationPreferences();
    expect(result).toEqual(defaults);
  });
});

// ---------------------------------------------------------------------------
// 7. Migration: current version with partial events
// ---------------------------------------------------------------------------
describe('migrateNotificationPreferences — partial events', () => {
  it('fills in missing event types with defaults when version matches', () => {
    const partial: Partial<NotificationPreferences> = {
      version: NOTIFICATION_PREFERENCES_VERSION,
      events: {
        payout_success: { in_app: false, email: true, push: true },
      } as never,
    };
    const result = migrateNotificationPreferences(partial);

    // The stored payout_success in_app:false should be preserved.
    expect(result.events['payout_success']['in_app']).toBe(false);
    // Missing event types should be filled with defaults.
    expect(result.events['tx_submit']['in_app']).toBe(true);
    expect(result.events['risk_warning']['push']).toBe(true);
    expect(result.version).toBe(NOTIFICATION_PREFERENCES_VERSION);
  });
});

// ---------------------------------------------------------------------------
// 8. Migration: future/unknown version
// ---------------------------------------------------------------------------
describe('migrateNotificationPreferences — unknown version', () => {
  it('returns safe defaults for a future version number', () => {
    const result = migrateNotificationPreferences({ version: 999 });
    const defaults = createDefaultNotificationPreferences();
    expect(result).toEqual(defaults);
  });
});

// ---------------------------------------------------------------------------
// 9. Privacy — storage key contains no PII
// ---------------------------------------------------------------------------
describe('PREFS_STORAGE_KEY privacy', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores data under a fixed key with no user IDs or amounts', () => {
    const prefs = createDefaultNotificationPreferences();
    persistNotificationPreferences(prefs);

    // Verify the constant key used to write to localStorage.
    const storageKey = 'stellar_notification_preferences';
    // The value written under that key must be non-null (i.e. setItem was called).
    const stored = localStorage.getItem(storageKey);
    expect(stored).not.toBeNull();
    // The storage key itself must not contain digits that look like amounts or account numbers.
    expect(/\d{6,}/.test(storageKey)).toBe(false);
    // The storage key must not contain 'user' or 'account'.
    expect(storageKey.toLowerCase()).not.toMatch(/user|account/);
  });
});

// ---------------------------------------------------------------------------
// 10. Channel enumeration — all three channels independently controllable
// ---------------------------------------------------------------------------
describe('channel independence', () => {
  it('toggles each channel independently for the same event', () => {
    let prefs = createDefaultNotificationPreferences();
    prefs = setNotificationPreference(prefs, 'payout_fail', 'in_app', false);
    prefs = setNotificationPreference(prefs, 'payout_fail', 'email', false);

    expect(isNotificationEnabled(prefs, 'payout_fail', 'in_app')).toBe(false);
    expect(isNotificationEnabled(prefs, 'payout_fail', 'email')).toBe(false);
    expect(isNotificationEnabled(prefs, 'payout_fail', 'push')).toBe(true);
  });

  it('toggling one event does not affect another event', () => {
    let prefs = createDefaultNotificationPreferences();
    prefs = setNotificationPreference(prefs, 'tx_confirm', 'push', false);

    expect(isNotificationEnabled(prefs, 'tx_confirm', 'push')).toBe(false);
    expect(isNotificationEnabled(prefs, 'payout_success', 'push')).toBe(true);
  });

  it('re-enabling a disabled channel works', () => {
    let prefs = createDefaultNotificationPreferences();
    prefs = setNotificationPreference(prefs, 'payout_cancelled', 'email', false);
    prefs = setNotificationPreference(prefs, 'payout_cancelled', 'email', true);

    expect(isNotificationEnabled(prefs, 'payout_cancelled', 'email')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Bonus: MANDATORY_NOTIFICATION_EVENTS set contents
// ---------------------------------------------------------------------------
describe('MANDATORY_NOTIFICATION_EVENTS', () => {
  it('contains risk_warning', () => {
    expect(MANDATORY_NOTIFICATION_EVENTS.has('risk_warning')).toBe(true);
  });

  it('does not contain regular payout events', () => {
    expect(MANDATORY_NOTIFICATION_EVENTS.has('payout_success')).toBe(false);
    expect(MANDATORY_NOTIFICATION_EVENTS.has('tx_submit')).toBe(false);
    expect(MANDATORY_NOTIFICATION_EVENTS.has('payout_fail')).toBe(false);
  });
});
