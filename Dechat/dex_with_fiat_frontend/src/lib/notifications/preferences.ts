/**
 * Notification preferences shared by the payout digest (#456),
 * delivery metrics (#457), the accessible preferences UI (#458) and
 * push-subscription status (#459).
 *
 * Preferences contain no addresses, message bodies or credentials.
 */

export type NotificationChannel = 'in_app' | 'email' | 'push';
export type DigestFrequency = 'off' | 'daily' | 'weekly' | 'monthly';

export interface QuietHours {
  enabled: boolean;
  /** Local time, 24-hour "HH:MM". */
  start: string;
  /** Local time, 24-hour "HH:MM". May be earlier than start (overnight). */
  end: string;
}

export interface NotificationPreferences {
  channels: Record<NotificationChannel, boolean>;
  digestFrequency: DigestFrequency;
  quietHours: QuietHours;
  /** True once the user has unsubscribed from digests/notifications. */
  unsubscribed: boolean;
}

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  'in_app',
  'email',
  'push',
] as const;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  channels: { in_app: true, email: false, push: false },
  digestFrequency: 'off',
  quietHours: { enabled: false, start: '22:00', end: '07:00' },
  unsubscribed: false,
};

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidTimeOfDay(value: string): boolean {
  return TIME_PATTERN.test(value);
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * Validate preferences. Returns human-readable errors suitable for
 * announcing in the UI; an empty array means the value is usable.
 */
export function validateNotificationPreferences(
  prefs: NotificationPreferences,
): string[] {
  const errors: string[] = [];
  if (prefs.quietHours.enabled) {
    if (!isValidTimeOfDay(prefs.quietHours.start)) {
      errors.push('Quiet hours start must be a time in HH:MM format.');
    }
    if (!isValidTimeOfDay(prefs.quietHours.end)) {
      errors.push('Quiet hours end must be a time in HH:MM format.');
    }
    if (
      isValidTimeOfDay(prefs.quietHours.start) &&
      isValidTimeOfDay(prefs.quietHours.end) &&
      prefs.quietHours.start === prefs.quietHours.end
    ) {
      errors.push('Quiet hours start and end must be different times.');
    }
  }
  if (
    prefs.digestFrequency !== 'off' &&
    !prefs.channels.email &&
    !prefs.channels.in_app
  ) {
    errors.push(
      'Enable email or in-app notifications to receive a payout digest.',
    );
  }
  return errors;
}

/** True when `at` (local time) falls inside the quiet-hours window. */
export function isInQuietHours(quietHours: QuietHours, at: Date): boolean {
  if (!quietHours.enabled) return false;
  if (!isValidTimeOfDay(quietHours.start) || !isValidTimeOfDay(quietHours.end)) {
    return false;
  }
  const now = at.getHours() * 60 + at.getMinutes();
  const start = toMinutes(quietHours.start);
  const end = toMinutes(quietHours.end);
  if (start === end) return false;
  // Overnight window, e.g. 22:00-07:00.
  return start < end
    ? now >= start && now < end
    : now >= start || now < end;
}

/** Parse persisted preferences, falling back to defaults field by field. */
export function parseNotificationPreferences(
  raw: string | null,
): NotificationPreferences {
  if (!raw) return structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    const frequencies: DigestFrequency[] = ['off', 'daily', 'weekly', 'monthly'];
    return {
      channels: {
        in_app: parsed.channels?.in_app ?? true,
        email: parsed.channels?.email ?? false,
        push: parsed.channels?.push ?? false,
      },
      digestFrequency: frequencies.includes(parsed.digestFrequency as DigestFrequency)
        ? (parsed.digestFrequency as DigestFrequency)
        : 'off',
      quietHours: {
        enabled: parsed.quietHours?.enabled ?? false,
        start: isValidTimeOfDay(parsed.quietHours?.start ?? '')
          ? (parsed.quietHours as QuietHours).start
          : DEFAULT_NOTIFICATION_PREFERENCES.quietHours.start,
        end: isValidTimeOfDay(parsed.quietHours?.end ?? '')
          ? (parsed.quietHours as QuietHours).end
          : DEFAULT_NOTIFICATION_PREFERENCES.quietHours.end,
      },
      unsubscribed: parsed.unsubscribed ?? false,
    };
  } catch {
    return structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  }
}
