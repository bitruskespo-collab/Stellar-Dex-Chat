/**
 * Recent swap activity for the asset detail view (#385).
 *
 * Entries are decoded from authoritative Stellar (Horizon) operation records,
 * scoped to the viewing account, and deduplicated by operation id so repeated
 * ingestion cannot double-list a swap. Loading failures are explicit: an
 * error result is never presented as an empty history.
 */

export type SwapFinality = 'confirmed' | 'failed' | 'pending';

/** Subset of a Horizon operation record this decoder relies on. */
export interface HorizonOperationRecord {
  id: string;
  type: string;
  transaction_hash: string;
  created_at: string;
  transaction_successful?: boolean;
  from?: string;
  to?: string;
  source_account?: string;
  source_amount?: string;
  source_asset_type?: string;
  source_asset_code?: string;
  source_asset_issuer?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

export interface SwapAssetAmount {
  /** Decimal amount string exactly as recorded on-ledger. */
  amount: string;
  /** "XLM" for the native asset, otherwise "CODE:ISSUER". */
  asset: string;
}

export interface SwapActivityEntry {
  operationId: string;
  transactionHash: string;
  /** Ledger close time (ISO-8601) from the operation record. */
  ledgerTime: string;
  /** "SENT/RECEIVED" asset identifiers, e.g. "XLM/USDC:GABC…". */
  pair: string;
  sent: SwapAssetAmount;
  received: SwapAssetAmount;
  finality: SwapFinality;
}

const SWAP_OPERATION_TYPES = new Set([
  'path_payment_strict_send',
  'path_payment_strict_receive',
]);

export function assetIdentifier(type?: string, code?: string, issuer?: string): string | null {
  if (type === 'native') return 'XLM';
  if ((type === 'credit_alphanum4' || type === 'credit_alphanum12') && code && issuer) {
    return `${code}:${issuer}`;
  }
  return null;
}

/**
 * Decode one Horizon operation into a swap entry for `accountId`.
 * Returns null for non-swap operations, swaps the account is not a party to,
 * and records missing the fields a truthful entry requires.
 */
export function decodeSwapOperation(
  record: HorizonOperationRecord,
  accountId: string,
): SwapActivityEntry | null {
  if (!SWAP_OPERATION_TYPES.has(record.type)) return null;
  const sender = record.from ?? record.source_account;
  if (sender !== accountId && record.to !== accountId) return null;

  const sentAsset = assetIdentifier(
    record.source_asset_type,
    record.source_asset_code,
    record.source_asset_issuer,
  );
  const receivedAsset = assetIdentifier(record.asset_type, record.asset_code, record.asset_issuer);
  if (!sentAsset || !receivedAsset) return null;
  if (!record.source_amount || !record.amount) return null;
  if (!record.id || !record.transaction_hash || !Number.isFinite(Date.parse(record.created_at))) {
    return null;
  }

  const finality: SwapFinality =
    record.transaction_successful === true
      ? 'confirmed'
      : record.transaction_successful === false
        ? 'failed'
        : 'pending';

  return {
    operationId: record.id,
    transactionHash: record.transaction_hash,
    ledgerTime: new Date(record.created_at).toISOString(),
    pair: `${sentAsset}/${receivedAsset}`,
    sent: { amount: record.source_amount, asset: sentAsset },
    received: { amount: record.amount, asset: receivedAsset },
    finality,
  };
}

/**
 * Merge freshly ingested entries into the existing list. Duplicate operation
 * ids keep the first-seen entry; result is newest-first and capped.
 */
export function mergeSwapActivity(
  existing: SwapActivityEntry[],
  incoming: SwapActivityEntry[],
  cap = 100,
): SwapActivityEntry[] {
  const byId = new Map<string, SwapActivityEntry>();
  for (const entry of [...existing, ...incoming]) {
    if (!byId.has(entry.operationId)) byId.set(entry.operationId, entry);
  }
  return [...byId.values()]
    .sort((a, b) => b.ledgerTime.localeCompare(a.ledgerTime) || a.operationId.localeCompare(b.operationId))
    .slice(0, cap);
}

export type SwapActivityLoadResult =
  | { status: 'ok'; entries: SwapActivityEntry[] }
  | { status: 'error'; message: string };

/**
 * Load and decode one page of operations. A fetch failure resolves to an
 * explicit error result so the UI can show a failure state instead of
 * claiming the account has no swap activity.
 */
export async function loadSwapActivity(
  fetchOperations: () => Promise<HorizonOperationRecord[]>,
  accountId: string,
): Promise<SwapActivityLoadResult> {
  try {
    const records = await fetchOperations();
    const entries = records
      .map((record) => decodeSwapOperation(record, accountId))
      .filter((entry): entry is SwapActivityEntry => entry !== null);
    return { status: 'ok', entries: mergeSwapActivity([], entries) };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Swap activity could not be loaded.',
    };
  }
}
