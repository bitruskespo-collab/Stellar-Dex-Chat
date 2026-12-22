'use client';

import { useId, useState } from 'react';
import {
  isValidTimeZone,
  validateNotificationPreferences,
  type DigestFrequency,
  type NotificationChannel,
  type NotificationPreferences as NotificationPreferencesValue,
} from '@/lib/notifications/preferences';
import type {
  PushRecoveryAction,
  PushStatus,
} from '@/lib/notifications/pushSubscription';

const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  in_app: 'In-app notifications',
  email: 'Email notifications',
  push: 'Push notifications on this device',
};

const RECOVERY_LABELS: Record<PushRecoveryAction, string> = {
  enable_on_this_device: 'Enable push on this device',
  reauthorize_this_device: 'Reauthorize push on this device',
  open_browser_settings: 'How to allow notifications in browser settings',
  retry: 'Re-check push status',
  use_another_channel: 'Use email or in-app notifications instead',
};

export interface NotificationPreferencesProps {
  value: NotificationPreferencesValue;
  onChange: (next: NotificationPreferencesValue) => void;
  pushStatus: PushStatus;
  onPushRecoveryAction?: (action: PushRecoveryAction) => void;
}

/**
 * Keyboard- and screen-reader-accessible notification preferences (#458).
 * Every control is a native, labelled form element; validation and
 * status changes are announced through live regions. Push status (#459)
 * is shown exactly as derived - never as enabled unless subscribed.
 */
function getLocalTimeZone(): string | undefined {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(tz) ? tz : undefined;
  } catch {
    return undefined;
  }
}

const COMMON_TIME_ZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Africa/Lagos',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export default function NotificationPreferences({
  value,
  onChange,
  pushStatus,
  onPushRecoveryAction,
}: NotificationPreferencesProps) {
  const uid = useId();
  const [announcement, setAnnouncement] = useState('');
  const errors = validateNotificationPreferences(value);
  const quietError = errors.find((error) => error.startsWith('Quiet hours'));
  const digestError = errors.find((error) => error.startsWith('Enable email'));
  const localTimeZone = getLocalTimeZone();
  const timeZoneOptions = Array.from(
    new Set([
      ...COMMON_TIME_ZONES,
      ...(localTimeZone ? [localTimeZone] : []),
      ...(value.quietHours.timeZone ? [value.quietHours.timeZone] : []),
    ]),
  );

  const update = (
    next: NotificationPreferencesValue,
    message: string,
  ) => {
    onChange(next);
    setAnnouncement(message);
  };

  const toggleChannel = (channel: NotificationChannel, checked: boolean) =>
    update(
      { ...value, channels: { ...value.channels, [channel]: checked } },
      `${CHANNEL_LABELS[channel]} ${checked ? 'enabled' : 'disabled'}.`,
    );

  return (
    <div>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <fieldset>
        <legend>Notification channels</legend>
        {(Object.keys(CHANNEL_LABELS) as NotificationChannel[]).map(
          (channel) => {
            const id = `${uid}-${channel}`;
            return (
              <div key={channel}>
                <input
                  id={id}
                  type="checkbox"
                  checked={value.channels[channel]}
                  onChange={(event) =>
                    toggleChannel(channel, event.target.checked)
                  }
                />
                <label htmlFor={id}>{CHANNEL_LABELS[channel]}</label>
              </div>
            );
          },
        )}
      </fieldset>

      <div>
        <p id={`${uid}-push-status`}>
          <strong>{pushStatus.label}.</strong> {pushStatus.description}
        </p>
        {pushStatus.recoveryActions.map((action) => (
          <button
            key={action}
            type="button"
            aria-describedby={`${uid}-push-status`}
            onClick={() => onPushRecoveryAction?.(action)}
          >
            {RECOVERY_LABELS[action]}
          </button>
        ))}
      </div>

      <fieldset>
        <legend>Payout activity digest</legend>
        <label htmlFor={`${uid}-digest-frequency`}>Digest frequency</label>
        <select
          id={`${uid}-digest-frequency`}
          value={value.digestFrequency}
          aria-invalid={digestError ? true : undefined}
          aria-describedby={digestError ? `${uid}-digest-error` : undefined}
          onChange={(event) =>
            update(
              {
                ...value,
                digestFrequency: event.target.value as DigestFrequency,
                unsubscribed:
                  event.target.value === 'off' ? value.unsubscribed : false,
              },
              event.target.value === 'off'
                ? 'Payout digest turned off.'
                : `Payout digest set to ${event.target.value}.`,
            )
          }
        >
          <option value="off">Off</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        {digestError ? (
          <p id={`${uid}-digest-error`} role="alert">
            {digestError}
          </p>
        ) : null}
        <div>
          <input
            id={`${uid}-unsubscribed`}
            type="checkbox"
            checked={value.unsubscribed}
            onChange={(event) =>
              update(
                { ...value, unsubscribed: event.target.checked },
                event.target.checked
                  ? 'Unsubscribed from payout digests.'
                  : 'Subscribed to payout digests.',
              )
            }
          />
          <label htmlFor={`${uid}-unsubscribed`}>
            Unsubscribe from payout digests
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Quiet hours</legend>
        <div>
          <input
            id={`${uid}-quiet-enabled`}
            type="checkbox"
            checked={value.quietHours.enabled}
            aria-describedby={`${uid}-quiet-help`}
            onChange={(event) =>
              update(
                {
                  ...value,
                  quietHours: {
                    ...value.quietHours,
                    enabled: event.target.checked,
                  },
                },
                event.target.checked
                  ? 'Quiet hours enabled.'
                  : 'Quiet hours disabled.',
              )
            }
          />
          <label htmlFor={`${uid}-quiet-enabled`}>Enable quiet hours</label>
        </div>
        <p id={`${uid}-quiet-help`}>
          Digests and non-urgent notifications are held during quiet hours.
          Urgent security notices bypass quiet hours. Times are evaluated in
          the selected time zone (including daylight-saving transitions).
        </p>
        <div>
          <label htmlFor={`${uid}-quiet-start`}>Quiet hours start</label>
          <input
            id={`${uid}-quiet-start`}
            type="time"
            value={value.quietHours.start}
            disabled={!value.quietHours.enabled}
            aria-invalid={quietError ? true : undefined}
            aria-describedby={quietError ? `${uid}-quiet-error` : undefined}
            onChange={(event) =>
              update(
                {
                  ...value,
                  quietHours: {
                    ...value.quietHours,
                    start: event.target.value,
                  },
                },
                `Quiet hours start set to ${event.target.value}.`,
              )
            }
          />
        </div>
        <div>
          <label htmlFor={`${uid}-quiet-end`}>Quiet hours end</label>
          <input
            id={`${uid}-quiet-end`}
            type="time"
            value={value.quietHours.end}
            disabled={!value.quietHours.enabled}
            aria-invalid={quietError ? true : undefined}
            aria-describedby={quietError ? `${uid}-quiet-error` : undefined}
            onChange={(event) =>
              update(
                {
                  ...value,
                  quietHours: { ...value.quietHours, end: event.target.value },
                },
                `Quiet hours end set to ${event.target.value}.`,
              )
            }
          />
        </div>
        <div>
          <label htmlFor={`${uid}-quiet-timezone`}>Quiet hours time zone</label>
          <select
            id={`${uid}-quiet-timezone`}
            value={value.quietHours.timeZone ?? ''}
            disabled={!value.quietHours.enabled}
            aria-invalid={quietError ? true : undefined}
            aria-describedby={quietError ? `${uid}-quiet-error` : undefined}
            onChange={(event) =>
              update(
                {
                  ...value,
                  quietHours: {
                    ...value.quietHours,
                    timeZone: event.target.value || undefined,
                  },
                },
                event.target.value
                  ? `Quiet hours time zone set to ${event.target.value}.`
                  : 'Quiet hours time zone set to device local time.',
              )
            }
          >
            <option value="">
              Device local time{localTimeZone ? ` (${localTimeZone})` : ''}
            </option>
            {timeZoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>
        {quietError ? (
          <p id={`${uid}-quiet-error`} role="alert">
            {quietError}
          </p>
        ) : null}
      </fieldset>
    </div>
  );
}
