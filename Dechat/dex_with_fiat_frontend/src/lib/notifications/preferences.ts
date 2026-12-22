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
  /**
   * IANA time zone name (e.g. "America/New_York") used to evaluate quiet
   * hours. When missing or invalid, evaluation falls back to the runtime's
   * local time zone so behavior remains deterministic for the current device.
   */
  timeZone?: string;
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

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) return false;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

function getMinutesInTimeZone(at: Date, timeZone?: string): number {
  if (isValidTimeZone(timeZone)) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        hourCycle: 'h23',
      }).formatToParts(at);
      const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN);
      const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
      if (Number.isFinite(hour) && Number.isFinite(minute)) {
        return hour * 60 + minute;
      }
    } catch {
      // fall through to local time
    }
  }
  return at.getHours() * 60 + at.getMinutes();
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
    if (
      prefs.quietHours.timeZone !== undefined &&
      !isValidTimeZone(prefs.quietHours.timeZone)
    ) {
      errors.push('Quiet hours time zone must be a valid IANA time zone.');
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

export type QuietHoursDecisionReason =
  | 'disabled'
  | 'invalid_time'
  | 'in_window'
  | 'outside_window';

export interface QuietHoursDecision {
  inQuietHours: boolean;
  reason: QuietHoursDecisionReason;
  /** Resolved IANA time zone when valid; otherwise undefined (local fallback). */
  timeZone?: string;
  localMinutes: number;
}

export function evaluateQuietHours(
  quietHours: QuietHours,
  at: Date,
): QuietHoursDecision {
  const timeZone = isValidTimeZone(quietHours.timeZone)
    ? quietHours.timeZone
    : undefined;
  const localMinutes = getMinutesInTimeZone(at, timeZone);
  if (!quietHours.enabled) {
    return { inQuietHours: false, reason: 'disabled', timeZone, localMinutes };
  }
  if (!isValidTimeOfDay(quietHours.start) || !isValidTimeOfDay(quietHours.end)) {
    return {
      inQuietHours: false,
      reason: 'invalid_time',
      timeZone,
      localMinutes,
    };
  }
  const start = toMinutes(quietHours.start);
  const end = toMinutes(quietHours.end);
  if (start === end) {
    return {
      inQuietHours: false,
      reason: 'invalid_time',
      timeZone,
      localMinutes,
    };
  }
  // Overnight window, e.g. 22:00-07:00.
  const inWindow =
    start < end
      ? localMinutes >= start && localMinutes < end
      : localMinutes >= start || localMinutes < end;
  return {
    inQuietHours: inWindow,
    reason: inWindow ? 'in_window' : 'outside_window',
    timeZone,
    localMinutes,
  };
}

/** True when `at` falls inside the quiet-hours window for the selected time zone. */
export function isInQuietHours(quietHours: QuietHours, at: Date): boolean {
  return evaluateQuietHours(quietHours, at).inQuietHours;
}

/**
 * Urgent security notices bypass quiet hours. All other notifications respect
 * the user's quiet-hours window.
 */
export function shouldSuppressForQuietHours(
  quietHours: QuietHours,
  at: Date,
  options: { urgentSecurity?: boolean } = {},
): boolean {
  if (options.urgentSecurity) return false;
  return isInQuietHours(quietHours, at);
}

/** Parse persisted preferences, falling back to defaults field by field. */
export function parseNotificationPreferences(
  raw: string | null,
): NotificationPreferences {
  if (!raw) return structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  try {
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    const frequencies: DigestFrequency[] = ['off', 'daily', 'weekly', 'monthly'];
    const timeZone = isValidTimeZone(parsed.quietHours?.timeZone)
      ? parsed.quietHours?.timeZone
      : undefined;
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
        ...(timeZone ? { timeZone } : {}),
      },
      unsubscribed: parsed.unsubscribed ?? false,
    };
  } catch {
    return structuredClone(DEFAULT_NOTIFICATION_PREFERENCES);
  }
}
