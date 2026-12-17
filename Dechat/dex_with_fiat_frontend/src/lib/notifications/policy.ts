/**
 * Payout notification policy matrix (#462).
 *
 * Maps every normalized payout state to the channels and urgency used to
 * notify the account holder. Unknown provider statuses never produce a
 * completion-style notice: they surface in-app only, at low urgency, with
 * wording that says the status is unconfirmed.
 */

export type NormalizedPayoutState =
  | 'initiated'
  | 'pending'
  | 'processing'
  | 'success'
  | 'failed'
  | 'reversed'
  | 'cancelled'
  | 'disputed'
  | 'unknown';

export type NotificationChannel = 'in_app' | 'email' | 'push';
export type NotificationUrgency = 'low' | 'normal' | 'high';

export interface NotificationPolicy {
  state: NormalizedPayoutState;
  terminal: boolean;
  channels: readonly NotificationChannel[];
  urgency: NotificationUrgency;
  /** True only when the payout is confirmed complete. Never for unknown. */
  completionNotice: boolean;
  headline: string;
}

export const PAYOUT_NOTIFICATION_POLICY: Readonly<
  Record<NormalizedPayoutState, NotificationPolicy>
> = {
  initiated: {
    state: 'initiated', terminal: false, channels: ['in_app'],
    urgency: 'low', completionNotice: false, headline: 'Payout initiated',
  },
  pending: {
    state: 'pending', terminal: false, channels: ['in_app'],
    urgency: 'low', completionNotice: false, headline: 'Payout pending',
  },
  processing: {
    state: 'processing', terminal: false, channels: ['in_app'],
    urgency: 'normal', completionNotice: false, headline: 'Payout processing',
  },
  success: {
    state: 'success', terminal: true, channels: ['in_app', 'email', 'push'],
    urgency: 'normal', completionNotice: true, headline: 'Payout completed',
  },
  failed: {
    state: 'failed', terminal: true, channels: ['in_app', 'email', 'push'],
    urgency: 'high', completionNotice: false, headline: 'Payout failed',
  },
  reversed: {
    state: 'reversed', terminal: true, channels: ['in_app', 'email', 'push'],
    urgency: 'high', completionNotice: false, headline: 'Payout reversed',
  },
  cancelled: {
    state: 'cancelled', terminal: true, channels: ['in_app', 'email'],
    urgency: 'normal', completionNotice: false, headline: 'Payout cancelled',
  },
  disputed: {
    state: 'disputed', terminal: false, channels: ['in_app', 'email'],
    urgency: 'high', completionNotice: false, headline: 'Payout under dispute',
  },
  unknown: {
    state: 'unknown', terminal: false, channels: ['in_app'],
    urgency: 'low', completionNotice: false,
    headline: 'Payout status unconfirmed',
  },
};

const PROVIDER_STATUS_MAP: Readonly<Record<string, NormalizedPayoutState>> = {
  initiated: 'initiated', created: 'initiated', queued: 'initiated',
  pending: 'pending', awaiting: 'pending',
  processing: 'processing', in_progress: 'processing', submitted: 'processing',
  success: 'success', successful: 'success', completed: 'success',
  settled: 'success', paid: 'success',
  failed: 'failed', failure: 'failed', rejected: 'failed', declined: 'failed',
  reversed: 'reversed', reversal: 'reversed', chargeback: 'reversed',
  cancelled: 'cancelled', canceled: 'cancelled', voided: 'cancelled',
  disputed: 'disputed', dispute: 'disputed', under_review: 'disputed',
};

/** Normalize any provider status string; unrecognized values are `unknown`. */
export function normalizePayoutState(raw: unknown): NormalizedPayoutState {
  if (typeof raw !== 'string') return 'unknown';
  return PROVIDER_STATUS_MAP[raw.trim().toLowerCase()] ?? 'unknown';
}

export interface NotificationPreferences {
  email?: boolean;
  push?: boolean;
}

/**
 * Resolve the policy for a provider status, applying user channel
 * preferences. In-app is always kept so history remains complete; email and
 * push can be opted out. Preferences never upgrade an unknown status into a
 * completion notice.
 */
export function resolveNotificationPolicy(
  rawStatus: unknown,
  preferences: NotificationPreferences = {},
): NotificationPolicy {
  const policy = PAYOUT_NOTIFICATION_POLICY[normalizePayoutState(rawStatus)];
  const channels = policy.channels.filter((channel) => {
    if (channel === 'email') return preferences.email !== false;
    if (channel === 'push') return preferences.push !== false;
    return true;
  });
  return { ...policy, channels };
}
