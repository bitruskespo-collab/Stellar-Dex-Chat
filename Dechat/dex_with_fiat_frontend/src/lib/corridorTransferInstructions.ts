export type SupportedCorridor = 'NGN' | 'GHS' | 'KES' | 'GBP' | 'EUR';

export interface TransferInstructionInput {
  corridor: SupportedCorridor;
  referenceCode: string;
  amount: number;
  recipientName: string;
}

export interface BankTransferInstruction {
  corridor: SupportedCorridor;
  rail: string;
  reference: string;
  estimatedSettlement: string;
  steps: string[];
}

const CORRIDOR_META: Record<
  SupportedCorridor,
  { rail: string; estimatedSettlement: string; prefix: string }
> = {
  NGN: {
    rail: 'NIP Instant Transfer',
    estimatedSettlement: '5-15 minutes',
    prefix: 'NGN',
  },
  GHS: {
    rail: 'GhIPSS Instant Pay',
    estimatedSettlement: '10-30 minutes',
    prefix: 'GHS',
  },
  KES: {
    rail: 'PesaLink / RTGS',
    estimatedSettlement: '15-45 minutes',
    prefix: 'KES',
  },
  GBP: {
    rail: 'Faster Payments (FPS)',
    estimatedSettlement: 'Under 2 hours',
    prefix: 'GBP',
  },
  EUR: {
    rail: 'SEPA Instant',
    estimatedSettlement: 'Under 1 business day',
    prefix: 'EUR',
  },
};

export function generateCorridorTransferInstructions(
  input: TransferInstructionInput,
): BankTransferInstruction {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new Error('Transfer amount must be positive');
  }
  const cleanRef = input.referenceCode.trim().toUpperCase();
  if (!cleanRef) {
    throw new Error('Reference code is required');
  }

  const meta = CORRIDOR_META[input.corridor];
  const formattedRef = `${meta.prefix}-${cleanRef}`;

  return {
    corridor: input.corridor,
    rail: meta.rail,
    reference: formattedRef,
    estimatedSettlement: meta.estimatedSettlement,
    steps: [
      `Send ${input.amount.toFixed(2)} ${input.corridor} via ${meta.rail}.`,
      `Verify recipient name matches ${input.recipientName.trim()}.`,
      `Include reference ${formattedRef} in the transfer narration.`,
    ],
  };
}
