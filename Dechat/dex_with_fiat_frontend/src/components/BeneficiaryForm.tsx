import { useEffect, useMemo, useState } from "react";

export type BeneficiaryFieldType = "text" | "iban" | "accountNumber" | "routingNumber" | "swift" | "email" | "phone";

export interface BeneficiaryFieldSchema {
  key: string;
  label: string;
  type: BeneficiaryFieldType;
  required?: boolean;
  helpText?: string;
  pattern?: string;
  placeholder?: string;
}

export interface CorridorBeneficiarySchema {
  corridor: string;
  fields: BeneficiaryFieldSchema[];
}

export type BeneficiaryValues = Record<string, string>;

export interface BeneficiaryFormProps {
  corridor: string;
  schemas: CorridorBeneficiarySchema[];
  value?: BeneficiaryValues;
  onChange?: (values: BeneficiaryValues) => void;
  onSubmit?: (values: BeneficiaryValues) => void;
}

const DEFAULT_PATTERNS: Partial<Record<BeneficiaryFieldType, string>> = {
  iban: "^[A-Z]{2}[0-9A-Z]{13,32}$",
  accountNumber: "^[0-9]{6,20}$",
  routingNumber: "^[0-9]{6,9}$",
  swift: "^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$",
  email: "^[^\s@]+@[^\s@]+\.[^\s@]+$",
  phone: "^\+?[0-9][0-9\s-]{6,18}$",
};

function normalizeValue(field: BeneficiaryFieldSchema, raw: string): string {
  if (field.type === "iban" || field.type === "swift") {
    return raw.toUpperCase().replace(/\s+/g, "");
  }
  return raw;
}

function validateField(field: BeneficiaryFieldSchema, rawValue: string): string | null {
  const value = rawValue.trim();
  if (!value) {
    return field.required ? `${field.label} is required` : null;
  }
  const pattern = field.pattern ?? DEFAULT_PATTERNS[field.type];
  if (pattern) {
    try {
      if (!new RegExp(pattern).test(value)) {
        return `${field.label} has an invalid format`;
      }
    } catch {
      return `${field.label} has an invalid format`;
    }
  }
  return null;
}

export function BeneficiaryForm({
  corridor,
  schemas,
  value,
  onChange,
  onSubmit,
}: BeneficiaryFormProps) {
  const schema = useMemo(
    () => schemas.find((candidate) => candidate.corridor === corridor),
    [schemas, corridor],
  );

  const [values, setValues] = useState<BeneficiaryValues>(value ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (value) {
      setValues(value);
    }
  }, [value]);

  useEffect(() => {
    setValues((current) => {
      if (!schema) {
        return Object.keys(current).length === 0 ? current : {};
      }
      const allowedKeys = new Set(schema.fields.map((field) => field.key));
      const next: BeneficiaryValues = {};
      let changed = false;
      for (const [key, currentValue] of Object.entries(current)) {
        if (allowedKeys.has(key)) {
          next[key] = currentValue;
        } else {
          changed = true;
        }
      }
      return changed ? next : current;
    });
    setErrors({});
  }, [schema]);

  const updateValue = (field: BeneficiaryFieldSchema, raw: string) => {
    const nextValue = normalizeValue(field, raw);
    setValues((current) => {
      const next = { ...current, [field.key]: nextValue };
      onChange?.(next);
      return next;
    });
    setErrors((current) => {
      if (!current[field.key]) {
        return current;
      }
      const next = { ...current };
      delete next[field.key];
      return next;
    });
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!schema) {
      return;
    }
    const nextErrors: Record<string, string> = {};
    for (const field of schema.fields) {
      const error = validateField(field, values[field.key] ?? "");
      if (error) {
        nextErrors[field.key] = error;
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length === 0) {
      onSubmit?.(values);
    }
  };

  if (!schema) {
    return (
      <div role="alert" className="beneficiary-form__unsupported">
        Beneficiary details are not supported for corridor {corridor}.
      </div>
    );
  }

  return (
    <form className="beneficiary-form" onSubmit={handleSubmit} noValidate>
      {schema.fields.map((field) => {
        const fieldId = `beneficiary-${field.key}`;
        const error = errors[field.key];
        return (
          <div key={field.key} className="beneficiary-form__field">
            <label htmlFor={fieldId}>
              {field.label}
              {field.required ? <span aria-hidden="true"> *</span> : null}
            </label>
            <input
              id={fieldId}
              name={field.key}
              type={field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"}
              value={values[field.key] ?? ""}
              placeholder={field.placeholder}
              required={field.required}
              aria-invalid={error ? true : undefined}
              aria-describedby={field.helpText || error ? `${fieldId}-help` : undefined}
              onChange={(event) => updateValue(field, event.target.value)}
              onBlur={() => {
                const validationError = validateField(field, values[field.key] ?? "");
                setErrors((current) => {
                  const next = { ...current };
                  if (validationError) {
                    next[field.key] = validationError;
                  } else {
                    delete next[field.key];
                  }
                  return next;
                });
              }}
            />
            {field.helpText || error ? (
              <div id={`${fieldId}-help`} className="beneficiary-form__help">
                {error ? <span role="alert">{error}</span> : field.helpText}
              </div>
            ) : null}
          </div>
        );
      })}
      <button type="submit">Save beneficiary</button>
    </form>
  );
}

export default BeneficiaryForm;
