/**
 * GENERATED from docs/api/payout-openapi.yaml by
 * packages/payout-client/scripts/generate.mjs. Do not edit by hand;
 * regenerate instead. CI fails when this file is stale.
 */

export const PAYOUT_API_CONTRACT_VERSION = '1.1.0';

export interface InitiatePayoutRequest {
  schemaVersion?: 'v1';
  apiVersion?: 'v1';
  txHash: string;
  contractId: string;
  amount: string;
  currency: 'NGN' | 'USD' | 'EUR';
  recipientAccount: string;
  bankCode: string;
}

export interface PayoutResponse {
  reference: string;
  status: 'PENDING' | 'PROCESSING' | 'SUCCESS' | 'FAILED' | 'DISPUTED';
  amount: string;
  currency: string;
  providerReference?: string;
  updatedAt: string;
}

export interface LiabilityParityInput {
  liabilities: EscrowLiabilityInput[];
  reservations: PayoutReservationInput[];
  assetAliases?: Record<string, unknown>;
  filters?: Record<string, unknown>;
  sourceTruncated?: boolean;
}

export interface EscrowLiabilityInput {
  receiptId: string;
  asset: string;
  amountMinor: string;
  status?: 'active' | 'migrated' | 'released';
}

export interface PayoutReservationInput {
  payoutId: string;
  receiptId: string;
  asset: string;
  amountMinor: string;
  status?: 'reserved' | 'under_review' | 'settled' | 'released';
}

export interface LiabilityParityReport {
  schemaVersion: 1;
  readOnly: true;
  correctionsApplied: 0;
  ok: boolean;
  totals: Record<string, unknown>;
  byAsset: unknown[];
  byReceipt: unknown[];
  mismatches: LiabilityParityMismatch[];
}

export interface LiabilityParityMismatch {
  key: string;
  asset: string;
  receiptId: string;
  payoutIds?: unknown[];
  type: 'AMOUNT_MISMATCH' | 'MISSING_RESERVATION' | 'MISSING_LIABILITY' | 'DUPLICATE_RESERVATION' | 'INVALID_RECORD' | 'SOURCE_TRUNCATED';
  onChainMinor?: string;
  reservedMinor?: string;
  deltaMinor?: string;
  reason: string;
}

export interface PayoutOperation {
  method: string;
  path: string;
  operationId: string;
}

export const PAYOUT_OPERATIONS: readonly PayoutOperation[] = [
  { method: 'post', path: '/payouts/initiate', operationId: 'initiatePayout' },
  { method: 'get', path: '/payouts/{reference}/status', operationId: 'getPayoutStatus' },
  { method: 'get', path: '/admin/liability-parity', operationId: 'getEscrowLiabilityParity' },
  { method: 'post', path: '/admin/liability-parity', operationId: 'compareEscrowLiabilitySnapshot' },
];
