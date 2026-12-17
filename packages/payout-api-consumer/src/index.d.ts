export const CONTRACT_VERSION: "1.1.0";
export const SCHEMA_VERSION: "v1";
export const CORRELATION_HEADER: "X-Correlation-Id";

export type Currency = "NGN" | "USD" | "EUR";
export type PayoutStatus = "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "DISPUTED";

export interface InitiatePayoutRequest {
  schemaVersion?: "v1";
  apiVersion?: "v1";
  txHash: string;
  contractId: string;
  amount: string;
  currency: Currency;
  recipientAccount: string;
  bankCode: string;
}

export interface PayoutResponse {
  reference: string;
  status: PayoutStatus;
  amount: string;
  currency: string;
  providerReference?: string;
  updatedAt: string;
}

export interface ErrorResponse {
  error: string;
  message: string;
  code?: string;
  correlationId?: string;
}

export interface ValidationResult { ok: boolean; errors: string[]; unknownFields?: string[] }

export const PAYOUT_SCHEMAS: Readonly<Record<string, { required: string[]; enums: Record<string, string[]> }>>;
export function validateInitiatePayoutRequest(value: unknown): ValidationResult;
export function validatePayoutResponse(value: unknown): ValidationResult;
export function validateErrorResponse(value: unknown): ValidationResult;

export function isValidCorrelationId(value: unknown): boolean;
export function createCorrelationId(): string;
export function resolveCorrelationId(clientSupplied?: unknown): {
  correlationId: string;
  source: "client" | "generated" | "replaced-malformed";
  trustedForAuthorization: false;
};
export function correlationLogFields(correlationId?: string): { correlationId: string };
export function correlationResponseHeaders(correlationId?: string): Record<string, string>;

export interface DeprecationNotice {
  route: string;
  field?: string;
  deprecatedAt: string;
  sunsetAt: string;
  link?: string;
}
export const DEPRECATION_NOTICES: readonly DeprecationNotice[];
export function buildDeprecationHeaders(notice?: DeprecationNotice | null): Record<string, string>;
export function noticesForRoute(route: string, notices?: readonly DeprecationNotice[]): DeprecationNotice[];
export function assertNoStaleNotices(activeRoutes: string[], notices?: readonly DeprecationNotice[], now?: Date): true;
