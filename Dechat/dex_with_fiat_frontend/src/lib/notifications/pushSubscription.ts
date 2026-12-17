/**
 * Push subscription status and device-scoped recovery (#459).
 *
 * The UI may only claim notifications are enabled when permission is
 * granted AND this device has a live subscription AND no provider
 * failure has been observed.
 */

export type PushPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export type PushStatusKind =
  | 'subscribed'
  | 'unsupported'
  | 'blocked'
  | 'needs_permission'
  | 'needs_reauthorization'
  | 'provider_error';

export type PushRecoveryAction =
  | 'enable_on_this_device'
  | 'reauthorize_this_device'
  | 'open_browser_settings'
  | 'retry'
  | 'use_another_channel';

export interface PushSubscriptionState {
  supported: boolean;
  permission: PushPermission;
  hasSubscription: boolean;
  needsReauthorization?: boolean;
  providerError?: boolean;
}

export interface PushStatus {
  kind: PushStatusKind;
  /** True only for a genuinely subscribed device. */
  enabled: boolean;
  label: string;
  description: string;
  recoveryActions: PushRecoveryAction[];
}

export function derivePushStatus(state: PushSubscriptionState): PushStatus {
  if (!state.supported || state.permission === 'unsupported') {
    return {
      kind: 'unsupported',
      enabled: false,
      label: 'Push not supported on this device',
      description:
        'This browser does not support push notifications. Use email or in-app notifications instead.',
      recoveryActions: ['use_another_channel'],
    };
  }
  if (state.permission === 'denied') {
    return {
      kind: 'blocked',
      enabled: false,
      label: 'Push blocked on this device',
      description:
        'Notifications are blocked in this browser. Allow them in your browser site settings, then re-check.',
      recoveryActions: ['open_browser_settings', 'retry'],
    };
  }
  if (state.providerError) {
    return {
      kind: 'provider_error',
      enabled: false,
      label: 'Push unavailable on this device',
      description:
        'The notification provider could not confirm this device. Notifications are not enabled yet.',
      recoveryActions: ['retry', 'use_another_channel'],
    };
  }
  if (state.needsReauthorization || (state.permission === 'granted' && !state.hasSubscription)) {
    return {
      kind: 'needs_reauthorization',
      enabled: false,
      label: 'Push needs reauthorization on this device',
      description:
        'Permission was granted before, but this device has no active subscription. Reauthorize to finish enabling push.',
      recoveryActions: ['reauthorize_this_device'],
    };
  }
  if (state.permission === 'default') {
    return {
      kind: 'needs_permission',
      enabled: false,
      label: 'Push not enabled on this device',
      description: 'Enable push to get payout updates on this device.',
      recoveryActions: ['enable_on_this_device'],
    };
  }
  // permission === 'granted' && hasSubscription && no provider error
  return {
    kind: 'subscribed',
    enabled: true,
    label: 'Push enabled on this device',
    description: 'This device is subscribed to payout notifications.',
    recoveryActions: [],
  };
}

export interface PushEnvironment {
  notificationPermission?: () => PushPermission;
  getSubscription?: () => Promise<boolean>;
}

/**
 * Probe the current device. Injected dependencies keep this testable
 * and let permission changes be re-checked without a page reload.
 * Any probe failure is reported as a provider error, never as enabled.
 */
export async function probePushStatus(
  env: PushEnvironment = {},
): Promise<PushStatus> {
  const supported =
    typeof env.notificationPermission === 'function' ||
    (typeof window !== 'undefined' && 'Notification' in window);
  if (!supported) {
    return derivePushStatus({
      supported: false,
      permission: 'unsupported',
      hasSubscription: false,
    });
  }
  try {
    const permission =
      env.notificationPermission?.() ??
      (window.Notification.permission as PushPermission);
    let hasSubscription = false;
    if (env.getSubscription) {
      hasSubscription = await env.getSubscription();
    } else if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      const registration = await navigator.serviceWorker.getRegistration();
      hasSubscription = Boolean(
        await registration?.pushManager?.getSubscription(),
      );
    }
    return derivePushStatus({ supported: true, permission, hasSubscription });
  } catch {
    return derivePushStatus({
      supported: true,
      permission: 'default',
      hasSubscription: false,
      providerError: true,
    });
  }
}
