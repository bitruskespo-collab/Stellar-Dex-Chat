/**
 * @fileoverview Interactive payout API contract explorer model. Issue #483.
 *
 * The explorer is derived from the published OpenAPI schema
 * (docs/api/payout-openapi.yaml): buildExplorerModel() walks whatever schema
 * object it is given, so it always reflects the current contract version
 * instead of a hand-maintained copy. Serving it is development-only /
 * token-protected in production (guard.ts), and entered secrets are never
 * persisted: the model contains no credential values, and
 * sanitizeExplorerInput() redacts secret-shaped fields before display.
 */

import { redactSecrets } from './guard';

/** Must match `info.version` in docs/api/payout-openapi.yaml (tested). */
export const PAYOUT_API_CONTRACT_VERSION = '1.1.0';

export interface OpenApiSchemaLike {
  openapi?: string;
  info?: { title?: string; version?: string; description?: string };
  servers?: Array<{ url?: string; description?: string }>;
  paths?: Record<
    string,
    Record<
      string,
      {
        summary?: string;
        operationId?: string;
        parameters?: Array<{
          name?: string;
          in?: string;
          required?: boolean;
          description?: string;
        }>;
        responses?: Record<string, { description?: string }>;
      }
    >
  >;
}

export interface ExplorerOperation {
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
  parameters: Array<{
    name: string;
    in: string;
    required: boolean;
    description?: string;
  }>;
  responses: Array<{ status: string; description?: string }>;
}

export interface ExplorerModel {
  title: string;
  contractVersion: string;
  openapiVersion?: string;
  servers: Array<{ url: string; description?: string }>;
  operations: ExplorerOperation[];
  /** Explorer UI must keep entered secrets in memory only. */
  persistSecrets: false;
}

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

export function buildExplorerModel(schema: OpenApiSchemaLike): ExplorerModel {
  const contractVersion = schema.info?.version;
  if (!contractVersion) {
    throw new Error('OpenAPI schema is missing info.version.');
  }
  if (contractVersion !== PAYOUT_API_CONTRACT_VERSION) {
    throw new Error(
      `Explorer contract version mismatch: schema is ${contractVersion}, ` +
        `explorer expects ${PAYOUT_API_CONTRACT_VERSION}. Update the explorer.`,
    );
  }

  const operations: ExplorerOperation[] = [];
  for (const [path, pathItem] of Object.entries(schema.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const op = pathItem?.[method];
      if (!op) continue;
      operations.push({
        method: method.toUpperCase(),
        path,
        operationId: op.operationId,
        summary: op.summary,
        parameters: (op.parameters ?? [])
          .filter((p) => p.name)
          .map((p) => ({
            name: p.name!,
            in: p.in ?? 'query',
            required: p.required ?? false,
            description: p.description,
          })),
        responses: Object.entries(op.responses ?? {}).map(
          ([status, r]) => ({ status, description: r?.description }),
        ),
      });
    }
  }
  operations.sort(
    (a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
  );

  return {
    title: schema.info?.title ?? 'Payout API',
    contractVersion,
    openapiVersion: schema.openapi,
    servers: (schema.servers ?? [])
      .filter((s) => s.url)
      .map((s) => ({ url: s.url!, description: s.description })),
    operations,
    persistSecrets: false,
  };
}

/**
 * Minimal embedded descriptor of the published contract, used by the route
 * when the YAML file is not bundled. Version/paths are contract-tested
 * against docs/api/payout-openapi.yaml so it cannot silently drift.
 */
export const PAYOUT_API_CONTRACT_DESCRIPTOR: OpenApiSchemaLike = {
  openapi: '3.1.0',
  info: { title: 'FiatBridge Payout API', version: PAYOUT_API_CONTRACT_VERSION },
  servers: [
    { url: 'https://staging-api.stellar-dex-chat.org/v1', description: 'Testnet Staging Gateway' },
  ],
  paths: {
    '/payouts/initiate': {
      post: {
        summary: 'Initiate a fiat payout from verified contract deposit',
        operationId: 'initiatePayout',
        parameters: [
          { name: 'X-API-Version', in: 'header', required: false },
          { name: 'Idempotency-Key', in: 'header', required: true },
        ],
        responses: {
          '200': { description: 'Payout initiated successfully' },
          '400': { description: 'Validation error or invalid recipient details' },
          '409': { description: 'Idempotency conflict or duplicate payout reference' },
          '429': { description: 'Rate limit exceeded' },
          '406': { description: 'Unsupported payout API schema version' },
        },
      },
    },
    '/payouts/{reference}/status': {
      get: {
        summary: 'Get real-time status of payout operation',
        operationId: 'getPayoutStatus',
        parameters: [{ name: 'reference', in: 'path', required: true }],
        responses: { '200': { description: 'Authoritative payout status' } },
      },
    },
  },
};

/** Redact secrets from anything the explorer echoes back or logs. */
export function sanitizeExplorerInput<T>(input: T): T {
  return redactSecrets(input) as T;
}
