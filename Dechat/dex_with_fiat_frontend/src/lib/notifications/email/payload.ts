/**
 * Privacy-minimized notification payloads (#452).
 *
 * Email and push are unauthenticated channels: anyone with access to the
 * inbox or lock screen can read them. Payloads therefore carry only the
 * minimum needed to prompt a safe return to the authenticated application —
 * a generic status label and a deep link. Payout amounts, bank account
 * identifiers, and provider references are excluded unless a documented
 * privacy decision explicitly approves a specific field.
 */

export type NotificationCategory =
  | 'payout_status'
  | 'payout_receipt'
  | 'security_alert'
  | 'product_update';

/** Categories that are mandatory security communication (see unsubscribe). */
export const MANDATORY_CATEGORIES: ReadonlySet<NotificationCategory> =
  new Set(['security_alert']);

export type NotificationLocale = string;

export type SensitiveField = 'amount' | 'bankAccountId' | 'providerReference';

/**
 * A recorded privacy decision approving specific sensitive fields for a
 * category. Without one, no sensitive field may leave the application.
 */
export interface PrivacyDecision {
  /** Reference to the documented decision (e.g. ADR / ticket id). */
  reference: string;
  approvedFields: readonly SensitiveField[];
  approvedBy: string;
  approvedAt: string; // ISO timestamp
}

export interface NotificationSourceEvent {
  category: NotificationCategory;
  /**
   * Stable, machine-readable event code. Never localized or used as copy.
   * Defaults to the category when omitted.
   */
  eventCode?: string;
  /** Generic, non-sensitive status, e.g. "completed", "action required". */
  statusLabel: string;
  /** In-app deep link path, e.g. "/payouts". Must be a relative path. */
  actionPath: string;
  /** Optional event time for localized rendering. */
  occurredAt?: string | number | Date;
  // Sensitive fields that must NOT be copied into the payload by default.
  amount?: string;
  bankAccountId?: string;
  providerReference?: string;
}

export interface NotificationPayload {
  category: NotificationCategory;
  /** Stable, machine-readable event code. Never localized. */
  eventCode: string;
  subject: string;
  body: string;
  actionPath: string;
  locale: string;
  /** Only present when a privacy decision approved the field. */
  disclosed?: Partial<Record<SensitiveField, string>>;
}

export interface BuildNotificationPayloadOptions {
  locale?: NotificationLocale;
  fallbackLocale?: NotificationLocale;
}

const DEFAULT_LOCALE = 'en';
const SUPPORTED_LOCALES = new Set(['en', 'fr', 'es', 'pt', 'de']);

type TemplateCopy = { subject: string; body: (status: string) => string; cta: string; timeLabel: string };

const TEMPLATES: Record<string, Record<NotificationCategory, TemplateCopy>> = {
  en: {
    payout_status: {
      subject: 'Update on your payout',
      body: (status) => `There is an update for you: ${status}.`,
      cta: 'Sign in to the app to view the details securely.',
      timeLabel: 'Time',
    },
    payout_receipt: {
      subject: 'Your payout receipt is ready',
      body: (status) => `There is an update for you: ${status}.`,
      cta: 'Sign in to the app to view the details securely.',
      timeLabel: 'Time',
    },
    security_alert: {
      subject: 'Security alert for your account',
      body: (status) => `Security notice: ${status}.`,
      cta: 'Sign in to the app to view the details securely.',
      timeLabel: 'Time',
    },
    product_update: {
      subject: 'What is new',
      body: (status) => `There is an update for you: ${status}.`,
      cta: 'Sign in to the app to view the details securely.',
      timeLabel: 'Time',
    },
  },
  fr: {
    payout_status: {
      subject: 'Mise a jour de votre paiement',
      body: (status) => `Il y a une mise a jour pour vous : ${status}.`,
      cta: "Connectez-vous a l'application pour voir les details en toute securite.",
      timeLabel: 'Heure',
    },
    payout_receipt: {
      subject: 'Votre recu de paiement est pret',
      body: (status) => `Il y a une mise a jour pour vous : ${status}.`,
      cta: "Connectez-vous a l'application pour voir les details en toute securite.",
      timeLabel: 'Heure',
    },
    security_alert: {
      subject: 'Alerte de securite pour votre compte',
      body: (status) => `Avis de securite : ${status}.`,
      cta: "Connectez-vous a l'application pour voir les details en toute securite.",
      timeLabel: 'Heure',
    },
    product_update: {
      subject: 'Nouveautes',
      body: (status) => `Il y a une mise a jour pour vous : ${status}.`,
      cta: "Connectez-vous a l'application pour voir les details en toute securite.",
      timeLabel: 'Heure',
    },
  },
  es: {
    payout_status: {
      subject: 'Actualizacion de tu pago',
      body: (status) => `Hay una actualizacion para ti: ${status}.`,
      cta: 'Inicia sesion en la aplicacion para ver los detalles de forma segura.',
      timeLabel: 'Hora',
    },
    payout_receipt: {
      subject: 'Tu recibo de pago esta listo',
      body: (status) => `Hay una actualizacion para ti: ${status}.`,
      cta: 'Inicia sesion en la aplicacion para ver los detalles de forma segura.',
      timeLabel: 'Hora',
    },
    security_alert: {
      subject: 'Alerta de seguridad para tu cuenta',
      body: (status) => `Aviso de seguridad: ${status}.`,
      cta: 'Inicia sesion en la aplicacion para ver los detalles de forma segura.',
      timeLabel: 'Hora',
    },
    product_update: {
      subject: 'Novedades',
      body: (status) => `Hay una actualizacion para ti: ${status}.`,
      cta: 'Inicia sesion en la aplicacion para ver los detalles de forma segura.',
      timeLabel: 'Hora',
    },
  },
  pt: {
    payout_status: {
      subject: 'Atualizacao do seu pagamento',
      body: (status) => `Ha uma atualizacao para voce: ${status}.`,
      cta: 'Entre no aplicativo para ver os detalhes com seguranca.',
      timeLabel: 'Hora',
    },
    payout_receipt: {
      subject: 'Seu recibo de pagamento esta pronto',
      body: (status) => `Ha uma atualizacao para voce: ${status}.`,
      cta: 'Entre no aplicativo para ver os detalhes com seguranca.',
      timeLabel: 'Hora',
    },
    security_alert: {
      subject: 'Alerta de seguranca da sua conta',
      body: (status) => `Aviso de seguranca: ${status}.`,
      cta: 'Entre no aplicativo para ver os detalhes com seguranca.',
      timeLabel: 'Hora',
    },
    product_update: {
      subject: 'Novidades',
      body: (status) => `Ha uma atualizacao para voce: ${status}.`,
      cta: 'Entre no aplicativo para ver os detalhes com seguranca.',
      timeLabel: 'Hora',
    },
  },
  de: {
    payout_status: {
      subject: 'Aktualisierung zu deiner Auszahlung',
      body: (status) => `Es gibt ein Update fuer dich: ${status}.`,
      cta: 'Melde dich in der App an, um die Details sicher anzusehen.',
      timeLabel: 'Zeit',
    },
    payout_receipt: {
      subject: 'Dein Auszahlungsbeleg ist bereit',
      body: (status) => `Es gibt ein Update fuer dich: ${status}.`,
      cta: 'Melde dich in der App an, um die Details sicher anzusehen.',
      timeLabel: 'Zeit',
    },
    security_alert: {
      subject: 'Sicherheitswarnung fuer dein Konto',
      body: (status) => `Sicherheitshinweis: ${status}.`,
      cta: 'Melde dich in der App an, um die Details sicher anzusehen.',
      timeLabel: 'Zeit',
    },
    product_update: {
      subject: 'Neuigkeiten',
      body: (status) => `Es gibt ein Update fuer dich: ${status}.`,
      cta: 'Melde dich in der App an, um die Details sicher anzusehen.',
      timeLabel: 'Zeit',
    },
  },
};

function normalizeLocale(locale: unknown): string | undefined {
  if (typeof locale !== 'string') return undefined;
  const trimmed = locale.trim().replace('_', '-');
  if (!trimmed) return undefined;
  try {
    const [canonical] = Intl.getCanonicalLocales(trimmed);
    if (!canonical) return undefined;
    const base = canonical.toLowerCase().split('-')[0];
    return SUPPORTED_LOCALES.has(base) ? base : undefined;
  } catch {
    return undefined;
  }
}

export function resolveNotificationLocale(
  locale?: NotificationLocale,
  fallbackLocale: NotificationLocale = DEFAULT_LOCALE,
): string {
  return (
    normalizeLocale(locale) ??
    normalizeLocale(fallbackLocale) ??
    DEFAULT_LOCALE
  );
}

function formatOccurredAt(
  value: NotificationSourceEvent['occurredAt'],
  locale: string,
): string | undefined {
  if (value === undefined) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function formatAmount(amount: string, locale: string): string {
  const match = amount.trim().match(/^([A-Z]{3})\s+(-?[0-9][0-9,]*(?:\.[0-9]+)?)$/);
  if (!match) return amount;
  const [, currency, numeric] = match;
  const value = Number(numeric.replace(/,/g, ''));
  if (!Number.isFinite(value)) return amount;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      maximumFractionDigits: 8,
    })
      .format(value)
      .replace(/\u00A0|\u202F/g, ' ');
  } catch {
    return amount;
  }
}

function assertRelativePath(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
    throw new Error('actionPath must be a relative in-app path');
  }
}

export function buildNotificationPayload(
  event: NotificationSourceEvent,
  privacyDecision?: PrivacyDecision,
  options: BuildNotificationPayloadOptions = {},
): NotificationPayload {
  assertRelativePath(event.actionPath);
  const locale = resolveNotificationLocale(options.locale, options.fallbackLocale);
  const template = TEMPLATES[locale][event.category];
  const occurredAt = formatOccurredAt(event.occurredAt, locale);
  const bodyParts = [template.body(event.statusLabel), template.cta];
  if (occurredAt) bodyParts.splice(1, 0, `${template.timeLabel}: ${occurredAt}.`);
  const payload: NotificationPayload = {
    category: event.category,
    eventCode: event.eventCode ?? event.category,
    subject: template.subject,
    body: bodyParts.join(' '),
    actionPath: event.actionPath,
    locale,
  };

  if (privacyDecision) {
    if (!privacyDecision.reference || !privacyDecision.approvedBy) {
      throw new Error(
        'A privacy decision must cite its reference and approver',
      );
    }
    const disclosed: Partial<Record<SensitiveField, string>> = {};
    for (const field of privacyDecision.approvedFields) {
      const value = event[field];
      if (value !== undefined) {
        disclosed[field] =
          field === 'amount' ? formatAmount(value, locale) : value;
      }
    }
    if (Object.keys(disclosed).length > 0) payload.disclosed = disclosed;
  }

  assertPayloadMinimized(payload, event, privacyDecision);
  return payload;
}

/**
 * Defence-in-depth assertion: no sensitive source value may appear anywhere
 * in the serialized payload unless a privacy decision approved that field.
 */
export function assertPayloadMinimized(
  payload: NotificationPayload,
  source: NotificationSourceEvent,
  privacyDecision?: PrivacyDecision,
): void {
  const serialized = JSON.stringify(payload);
  const fields: SensitiveField[] = [
    'amount',
    'bankAccountId',
    'providerReference',
  ];
  for (const field of fields) {
    const value = source[field];
    if (!value) continue;
    const approved = privacyDecision?.approvedFields.includes(field);
    if (!approved && serialized.includes(value)) {
      throw new Error(
        `Notification payload leaks sensitive field "${field}" without a documented privacy decision`,
      );
    }
  }

  // Transaction identifiers/event codes must never be localized or altered.
  if (source.eventCode && payload.eventCode !== source.eventCode) {
    throw new Error('Notification payload must preserve the stable event code');
  }
  if (!/^[a-z0-9_.:-]+$/.test(payload.eventCode)) {
    throw new Error('Notification event code must be a stable identifier');
  }
}
