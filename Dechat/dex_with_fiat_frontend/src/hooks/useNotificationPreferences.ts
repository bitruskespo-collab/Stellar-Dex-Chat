import { useState, useCallback } from 'react';
import {
  type NotificationPreferences,
  type NotificationEventType,
  type NotificationChannel,
  loadNotificationPreferences,
  persistNotificationPreferences,
  setNotificationPreference,
  isNotificationEnabled,
  MANDATORY_NOTIFICATION_EVENTS,
} from '@/lib/notificationPreferences';

export function useNotificationPreferences() {
  const [prefs, setPrefs] = useState<NotificationPreferences>(
    loadNotificationPreferences,
  );

  const setPreference = useCallback(
    (
      eventType: NotificationEventType,
      channel: NotificationChannel,
      enabled: boolean,
    ) => {
      setPrefs((current) => {
        const next = setNotificationPreference(current, eventType, channel, enabled);
        persistNotificationPreferences(next);
        return next;
      });
    },
    [],
  );

  const isMandatory = useCallback(
    (eventType: NotificationEventType) =>
      MANDATORY_NOTIFICATION_EVENTS.has(eventType),
    [],
  );

  const isEnabled = useCallback(
    (eventType: NotificationEventType, channel: NotificationChannel) =>
      isNotificationEnabled(prefs, eventType, channel),
    [prefs],
  );

  return { prefs, setPreference, isMandatory, isEnabled };
}
