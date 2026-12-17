/**
 * Human-readable swap receipts (#386).
 *
 * A receipt is built only from a confirmed on-ledger swap entry — never from
 * a client-side quote — so its amounts, asset identifiers, network,
 * transaction hash, and ledger time match the confirmed operation. Pending or
 * failed operations are refused rather than presented as completed.
 */

import type { SwapActivityEntry } from './swapActivity';

export interface SwapReceipt {
  network: string;
  transactionHash: string;
  ledgerTime: string;
  pair: string;
  sentAmount: string;
  sentAsset: string;
  receivedAmount: string;
  receivedAsset: string;
  status: 'completed';
}

export function buildSwapReceipt(entry: SwapActivityEntry, network: string): SwapReceipt {
  if (entry.finality !== 'confirmed') {
    throw new Error(
      `Cannot issue a completed-swap receipt for a ${entry.finality} operation (${entry.transactionHash}).`,
    );
  }
  if (!network.trim()) throw new Error('A receipt requires the network the swap settled on.');
  return {
    network,
    transactionHash: entry.transactionHash,
    ledgerTime: entry.ledgerTime,
    pair: entry.pair,
    sentAmount: entry.sent.amount,
    sentAsset: entry.sent.asset,
    receivedAmount: entry.received.amount,
    receivedAsset: entry.received.asset,
    status: 'completed',
  };
}

export function renderSwapReceiptText(receipt: SwapReceipt): string {
  return [
    'Stellar Dex Chat — Swap Receipt',
    '================================',
    `Status:           Completed`,
    `Network:          ${receipt.network}`,
    `Pair:             ${receipt.pair}`,
    `You sent:         ${receipt.sentAmount} ${receipt.sentAsset}`,
    `You received:     ${receipt.receivedAmount} ${receipt.receivedAsset}`,
    `Ledger time:      ${receipt.ledgerTime}`,
    `Transaction hash: ${receipt.transactionHash}`,
    '',
    'Amounts and identifiers are taken from the confirmed on-ledger',
    'operation, not from a pre-trade quote.',
    '',
  ].join('\n');
}

export function swapReceiptFilename(receipt: SwapReceipt): string {
  return `swap-receipt-${receipt.transactionHash.slice(0, 8)}.txt`;
}

/** Trigger a browser download of the receipt as a plain-text file. */
export function downloadSwapReceipt(receipt: SwapReceipt): void {
  const blob = new Blob([renderSwapReceiptText(receipt)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = swapReceiptFilename(receipt);
  anchor.click();
  URL.revokeObjectURL(url);
}
