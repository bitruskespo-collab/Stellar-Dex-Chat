import 'server-only';
import {
  buildNotificationPayload,
  MANDATORY_CATEGORIES,
  type BuildNotificationPayloadOptions,
  type NotificationSourceEvent,
  type PrivacyDecision,
} from './payload';
import type { DeliveryOutcome, EmailDeliveryProvider } from './provider';
import type { EmailVerificationService } from './verification';
import type { UnsubscribeService } from './unsubscribe';

/**
 * Orchestrates the email-notification policy (#452–#455):
 * verified destination -> preference check -> minimized payload ->
 * provider adapter with one-click unsubscribe headers on optional mail.
 */

export type SendNotificationResult =
  | { status: 'sent'; outcome: DeliveryOutcome }
  | { status: 'denied_unverified' }
  | { status: 'skipped_unsubscribed' };

export interface EmailNotificationServiceDeps {
  provider: EmailDeliveryProvider;
  verification: EmailVerificationService;
  unsubscribe: UnsubscribeService;
  fromAddress: string;
  appBaseUrl: string;
}

export interface SendNotificationInput {
  accountId: string;
  email: string;
  event: NotificationSourceEvent;
  idempotencyKey: string;
  privacyDecision?: PrivacyDecision;
  /** BCP-47 locale; invalid/unsupported locales fall back safely. */
  locale?: BuildNotificationPayloadOptions['locale'];
  fallbackLocale?: BuildNotificationPayloadOptions['fallbackLocale'];
}

export class EmailNotificationService {
  constructor(private readonly deps: EmailNotificationServiceDeps) {}

  async send(input: SendNotificationInput): Promise<SendNotificationResult> {
    const { event } = input;
    const mandatory = MANDATORY_CATEGORIES.has(event.category);

    // #454: account-specific payout notices require a verified destination.
    if (
      !mandatory &&
      !this.deps.verification.canReceivePayoutNotices(input.accountId, input.email)
    ) {
      return { status: 'denied_unverified' };
    }

    // #455: respect opt-outs for optional categories.
    if (this.deps.unsubscribe.isOptedOut(input.accountId, event.category)) {
      return { status: 'skipped_unsubscribed' };
    }

    // #452: minimized payload; sensitive fields stay in the app.
    const payload = buildNotificationPayload(event, input.privacyDecision, {
      locale: input.locale,
      fallbackLocale: input.fallbackLocale,
    });
    const headers = this.deps.unsubscribe.headersFor(
      input.accountId,
      event.category,
      (token) =>
        `${this.deps.appBaseUrl}/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`,
    );

    // #453: vendor isolation behind the provider adapter.
    const outcome = await this.deps.provider.send({
      to: input.email,
      from: this.deps.fromAddress,
      subject: payload.subject,
      textBody: `${payload.body}\n\n${this.deps.appBaseUrl}${payload.actionPath}`,
      headers,
      idempotencyKey: input.idempotencyKey,
    });
    return { status: 'sent', outcome };
  }
}
