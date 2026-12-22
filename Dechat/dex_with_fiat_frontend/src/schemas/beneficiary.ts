export type BeneficiaryFieldType = 'text' | 'digits' | 'iban' | 'email' | 'select';

export interface BeneficiaryFieldOption {
  value: string;
  label: string;
}

export interface BeneficiaryFieldDefinition {
  key: string;
  label: string;
  type: BeneficiaryFieldType;
  required: boolean;
  helpText?: string;
  placeholder?: string;
  pattern?: RegExp;
  patternMessage?: string;
  minLength?: number;
  maxLength?: number;
  options?: BeneficiaryFieldOption[];
}

export interface CorridorBeneficiarySchema {
  corridor: string;
  fields: BeneficiaryFieldDefinition[];
}

export type BeneficiaryValues = Record<string, string>;

export type BeneficiaryErrors = Record<string, string>;

const IBAN_PATTERN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DIGITS_PATTERN = /^\d+$/;

const CORRIDOR_SCHEMAS: Record<string, CorridorBeneficiarySchema> = {
  EUR: {
    corridor: 'EUR',
    fields: [
      {
        key: 'accountHolderName',
        label: 'Account holder name',
        type: 'text',
        required: true,
        helpText: 'Name exactly as it appears on the bank account.',
        minLength: 2,
        maxLength: 120,
      },
      {
        key: 'iban',
        label: 'IBAN',
        type: 'iban',
        required: true,
        helpText: 'Enter the full IBAN without spaces.',
        placeholder: 'DE89370400440532013000',
        pattern: IBAN_PATTERN,
        patternMessage: 'Enter a valid IBAN (2 letters, 2 digits, then 11-30 alphanumeric characters).',
      },
      {
        key: 'bic',
        label: 'BIC / SWIFT',
        type: 'text',
        required: false,
        helpText: 'Optional for SEPA transfers.',
        pattern: /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/,
        patternMessage: 'Enter a valid 8 or 11 character BIC.',
      },
    ],
  },
  NGN: {
    corridor: 'NGN',
    fields: [
      {
        key: 'accountHolderName',
        label: 'Account holder name',
        type: 'text',
        required: true,
        helpText: 'Name exactly as it appears on the bank account.',
        minLength: 2,
        maxLength: 120,
      },
      {
        key: 'accountNumber',
        label: 'NUBAN account number',
        type: 'digits',
        required: true,
        helpText: 'Enter the 10-digit NUBAN account number.',
        placeholder: '0123456789',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Account number must contain digits only.',
        minLength: 10,
        maxLength: 10,
      },
      {
        key: 'bankCode',
        label: 'Bank code',
        type: 'digits',
        required: true,
        helpText: 'Enter the 3-digit bank code.',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Bank code must contain digits only.',
        minLength: 3,
        maxLength: 3,
      },
    ],
  },
  KES: {
    corridor: 'KES',
    fields: [
      {
        key: 'accountHolderName',
        label: 'Account holder name',
        type: 'text',
        required: true,
        helpText: 'Name exactly as it appears on the bank account.',
        minLength: 2,
        maxLength: 120,
      },
      {
        key: 'accountNumber',
        label: 'Account number',
        type: 'digits',
        required: true,
        helpText: 'Enter the bank account number.',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Account number must contain digits only.',
        minLength: 6,
        maxLength: 16,
      },
      {
        key: 'bankCode',
        label: 'Bank code',
        type: 'digits',
        required: true,
        helpText: 'Enter the bank code.',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Bank code must contain digits only.',
        minLength: 2,
        maxLength: 6,
      },
    ],
  },
  USD: {
    corridor: 'USD',
    fields: [
      {
        key: 'accountHolderName',
        label: 'Account holder name',
        type: 'text',
        required: true,
        helpText: 'Name exactly as it appears on the bank account.',
        minLength: 2,
        maxLength: 120,
      },
      {
        key: 'accountNumber',
        label: 'Account number',
        type: 'digits',
        required: true,
        helpText: 'Enter the bank account number.',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Account number must contain digits only.',
        minLength: 4,
        maxLength: 17,
      },
      {
        key: 'routingNumber',
        label: 'Routing number',
        type: 'digits',
        required: true,
        helpText: 'Enter the 9-digit ABA routing number.',
        pattern: DIGITS_PATTERN,
        patternMessage: 'Routing number must contain digits only.',
        minLength: 9,
        maxLength: 9,
      },
      {
        key: 'accountType',
        label: 'Account type',
        type: 'select',
        required: true,
        helpText: 'Select the type of bank account.',
        options: [
          { value: 'checking', label: 'Checking' },
          { value: 'savings', label: 'Savings' },
        ],
      },
    ],
  },
};

export function getCorridorBeneficiarySchema(corridor: string): CorridorBeneficiarySchema {
  const normalized = corridor.trim().toUpperCase();
  const schema = CORRIDOR_SCHEMAS[normalized];
  if (!schema) {
    throw new Error(`No beneficiary schema configured for corridor "${corridor}".`);
  }
  return schema;
}

export function listCorridorBeneficiarySchemas(): CorridorBeneficiarySchema[] {
  return Object.values(CORRIDOR_SCHEMAS);
}

export function validateBeneficiaryField(
  field: BeneficiaryFieldDefinition,
  rawValue: string | undefined,
): string | undefined {
  const value = (rawValue ?? '').trim();

  if (!value) {
    return field.required ? `${field.label} is required.` : undefined;
  }

  if (field.minLength !== undefined && value.length < field.minLength) {
    return `${field.label} must be at least ${field.minLength} characters.`;
  }

  if (field.maxLength !== undefined && value.length > field.maxLength) {
    return `${field.label} must be at most ${field.maxLength} characters.`;
  }

  if (field.type === 'email' && !EMAIL_PATTERN.test(value)) {
    return field.patternMessage ?? `${field.label} must be a valid email address.`;
  }

  if (field.type === 'digits' && !DIGITS_PATTERN.test(value)) {
    return field.patternMessage ?? `${field.label} must contain digits only.`;
  }

  if (field.type === 'iban' && !IBAN_PATTERN.test(value.toUpperCase())) {
    return field.patternMessage ?? `${field.label} must be a valid IBAN.`;
  }

  if (field.pattern && !field.pattern.test(value)) {
    return field.patternMessage ?? `${field.label} has an invalid format.`;
  }

  if (field.type === 'select' && field.options) {
    const allowed = field.options.some((option) => option.value === value);
    if (!allowed) {
      return `${field.label} must be one of the available options.`;
    }
  }

  return undefined;
}

export function validateBeneficiaryValues(
  schema: CorridorBeneficiarySchema,
  values: BeneficiaryValues,
): BeneficiaryErrors {
  const errors: BeneficiaryErrors = {};
  for (const field of schema.fields) {
    const error = validateBeneficiaryField(field, values[field.key]);
    if (error) {
      errors[field.key] = error;
    }
  }
  return errors;
}

export function isBeneficiaryValid(
  schema: CorridorBeneficiarySchema,
  values: BeneficiaryValues,
): boolean {
  return Object.keys(validateBeneficiaryValues(schema, values)).length === 0;
}

/**
 * Removes values that are not part of the target corridor's schema so that
 * switching corridors never carries incompatible beneficiary data forward.
 */
export function clearIncompatibleBeneficiaryValues(
  schema: CorridorBeneficiarySchema,
  values: BeneficiaryValues,
): BeneficiaryValues {
  const allowedKeys = new Set(schema.fields.map((field) => field.key));
  const next: BeneficiaryValues = {};
  for (const [key, value] of Object.entries(values)) {
    if (allowedKeys.has(key)) {
      next[key] = value;
    }
  }
  return next;
}

export function applyCorridorChange(
  corridor: string,
  values: BeneficiaryValues,
): { schema: CorridorBeneficiarySchema; values: BeneficiaryValues } {
  const schema = getCorridorBeneficiarySchema(corridor);
  return {
    schema,
    values: clearIncompatibleBeneficiaryValues(schema, values),
  };
}
