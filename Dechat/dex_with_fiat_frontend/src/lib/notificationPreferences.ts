/**
 * Per-event notification preferences for payout and account events (Issue #449).
 *
 * Design decisions:
 * - Preferences are versioned: a schema version field allows future migrations.
 * - Defaults are conservative: all non-mandatory channels start enabled.
 * - Mandatory security notices (risk_warning) cannot be disabled by user preferences.
 * - The mandatory set is a compile-time constant so it cannot drift.
 */

export type NotificationChannel = 'in_app' | 'email' | 'push';

export type NotificationEventType =
  | 'tx_submit'
  | 'tx_confirm'
  | 'payout_pending'
  | 'payout_success'
  | 'payout_fail'
  | 'payout_cancelled'
  | 'risk_warning';

/** Events that must always be delivered regardless of user preferences. */
export const MANDATORY_NOTIFICATION_EVENTS: ReadonlySet<NotificationEventType> =
  new Set(['risk_warning']);

/** Current schema version. Increment when the preference shape changes. */
export const NOTIFICATION_PREFERENCES_VERSION = 1;

export type ChannelPreferences = Record<NotificationChannel, boolean>;

export type EventPreferences = Record<NotificationEventType, ChannelPreferences>;

export interface NotificationPreferences {
  version: number;
  events: EventPreferences;
}

/** All channels enabled by default. */
const DEFAULT_CHANNEL_PREFS: ChannelPreferences = {
  in_app: true,
  email: true,
  push: true,
};

const ALL_EVENT_TYPES: NotificationEventType[] = [
  'tx_submit',
  'tx_confirm',
  'payout_pending',
  'payout_success',
  'payout_fail',
  'payout_cancelled',
  'risk_warning',
];

export function createDefaultNotificationPreferences(): NotificationPreferences {
  const events = {} as EventPreferences;
  for (const eventType of ALL_EVENT_TYPES) {
    events[eventType] = { ...DEFAULT_CHANNEL_PREFS };
  }
  return { version: NOTIFICATION_PREFERENCES_VERSION, events };
}

/**
 * Returns true if the event+channel combination should deliver a notification,
 * taking mandatory-override and user preferences into account.
 *
 * Mandatory events always return true regardless of stored preferences.
 */
export function isNotificationEnabled(
  prefs: NotificationPreferences,
  eventType: NotificationEventType,
  channel: NotificationChannel,
): boolean {
  if (MANDATORY_NOTIFICATION_EVENTS.has(eventType)) return true;
  return prefs.events[eventType]?.[channel] ?? true;
}

/**
 * Produces a new preferences object with the given event+channel toggled.
 * Mandatory events are silently left unchanged.
 */
export function setNotificationPreference(
  prefs: NotificationPreferences,
  eventType: NotificationEventType,
  channel: NotificationChannel,
  enabled: boolean,
): NotificationPreferences {
  if (MANDATORY_NOTIFICATION_EVENTS.has(eventType)) return prefs;
  return {
    ...prefs,
    events: {
      ...prefs.events,
      [eventType]: {
        ...prefs.events[eventType],
        [channel]: enabled,
      },
    },
  };
}

/** localStorage key for persisted preferences. */
const PREFS_STORAGE_KEY = 'stellar_notification_preferences';

export function persistNotificationPreferences(
  prefs: NotificationPreferences,
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Quota errors are non-fatal.
  }
}

export function loadNotificationPreferences(): NotificationPreferences {
  if (typeof window === 'undefined') return createDefaultNotificationPreferences();
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return createDefaultNotificationPreferences();
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return migrateNotificationPreferences(parsed);
  } catch {
    return createDefaultNotificationPreferences();
  }
}

/**
 * Forward-only migration: bring an older stored version up to the current schema.
 * Version 1 → current: fill in any missing event types with defaults.
 */
export function migrateNotificationPreferences(
  raw: Partial<NotificationPreferences>,
): NotificationPreferences {
  const defaults = createDefaultNotificationPreferences();
  const version = raw.version ?? 0;
  if (version === NOTIFICATION_PREFERENCES_VERSION && raw.events) {
    // Merge in any event types added after the user last saved their prefs.
    const events = { ...defaults.events } as EventPreferences;
    for (const eventType of ALL_EVENT_TYPES) {
      if (raw.events[eventType as NotificationEventType]) {
        events[eventType] = {
          ...DEFAULT_CHANNEL_PREFS,
          ...raw.events[eventType as NotificationEventType],
        };
      }
    }
    return { version: NOTIFICATION_PREFERENCES_VERSION, events };
  }
  // Unknown or missing version: return safe defaults.
  return defaults;
}
