/**
 * Privacy-safe request diagnostics for integrators (#486).
 * Bounded, workspace-scoped records retrievable by correlation ID.
 * Credentials, full bank details, and raw provider payloads are never stored.
 */
export type SafeErrorClass = 'validation' | 'authorization' | 'provider' | 'rate_limit' | 'internal' | 'none';

export interface DiagnosticRecord {
  correlationId: string;
  workspaceId: string;
  environment: 'sandbox' | 'production';
  operation: string;
  outcome: 'succeeded' | 'failed';
  errorClass: SafeErrorClass;
  httpStatus: number;
  startedAt: string;
  completedAt: string;
  /** Redacted, allow-listed context only (e.g. currency, amount band). */
  context: Record<string, string>;
}

const MAX_RECORDS = 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const ALLOWED_CONTEXT_KEYS = new Set(['currency', 'amountBand', 'apiVersion', 'providerStatusClass']);
const records = new Map<string, DiagnosticRecord>();

export function classifyError(httpStatus: number): SafeErrorClass {
  if (httpStatus < 400) return 'none';
  if (httpStatus === 401 || httpStatus === 403) return 'authorization';
  if (httpStatus === 429) return 'rate_limit';
  if (httpStatus === 502 || httpStatus === 503 || httpStatus === 504) return 'provider';
  if (httpStatus >= 500) return 'internal';
  return 'validation';
}

function redactContext(context: Record<string, unknown> = {}): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(context)) {
    if (!ALLOWED_CONTEXT_KEYS.has(key)) continue; // drops credentials, account numbers, raw payloads
    safe[key] = String(value).slice(0, 64);
  }
  return safe;
}

export function recordDiagnostic(input: Omit<DiagnosticRecord, 'context' | 'errorClass'> & {
  context?: Record<string, unknown>;
}): DiagnosticRecord {
  const record: DiagnosticRecord = {
    ...input,
    errorClass: classifyError(input.httpStatus),
    context: redactContext(input.context),
  };
  records.set(record.correlationId, record);
  const cutoff = Date.now() - RETENTION_MS;
  for (const [id, r] of records) if (Date.parse(r.completedAt) < cutoff) records.delete(id);
  while (records.size > MAX_RECORDS) records.delete(records.keys().next().value as string);
  return record;
}

/** Returns the record only to its owning workspace; otherwise null (no existence leak). */
export function getDiagnostic(correlationId: string, workspaceId: string): DiagnosticRecord | null {
  const record = records.get(correlationId);
  if (!record || record.workspaceId !== workspaceId) return null;
  if (Date.parse(record.completedAt) < Date.now() - RETENTION_MS) return null;
  return record;
}

export function __resetDiagnosticsForTests(): void { records.clear(); }
