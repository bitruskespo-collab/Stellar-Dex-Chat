#!/usr/bin/env node
/**
 * Generates the typed payout client from docs/api/payout-openapi.yaml.
 * Deterministic and dependency-free: same contract in, same bytes out.
 * Usage: node scripts/generate.mjs [--check]
 * --check exits non-zero when the committed output is stale (CI gate).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const contractPath = join(here, '..', '..', '..', 'docs', 'api', 'payout-openapi.yaml');
const outPath = join(here, '..', 'src', 'generated.ts');
const yaml = readFileSync(contractPath, 'utf8');

const version = yaml.match(/^\s{2}version:\s*(\S+)$/m)?.[1];
if (!version) throw new Error('OpenAPI info.version not found');

/** Extract component schemas: name -> { required:Set, props:[{name,type,enum,ref,items}] } */
function parseSchemas(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === '  schemas:');
  if (start < 0) throw new Error('components.schemas not found');
  const schemas = {};
  let current = null;
  let section = null;
  let prop = null;
  for (const line of lines.slice(start + 1)) {
    const schemaMatch = line.match(/^    ([A-Za-z0-9_]+):$/);
    if (schemaMatch) {
      current = { required: new Set(), props: [] };
      schemas[schemaMatch[1]] = current;
      section = null; prop = null;
      continue;
    }
    if (!current) continue;
    if (/^      required:$/.test(line)) { section = 'required'; continue; }
    if (/^      properties:$/.test(line)) { section = 'props'; continue; }
    if (section === 'required') {
      const item = line.match(/^        - (\S+)$/);
      if (item) { current.required.add(item[1]); continue; }
    }
    if (section === 'props') {
      const propMatch = line.match(/^        ([A-Za-z0-9_]+):$/);
      if (propMatch) {
        prop = { name: propMatch[1] };
        current.props.push(prop);
        continue;
      }
      if (prop) {
        const type = line.match(/^          type: (\S+)$/);
        if (type) prop.type = type[1];
        if (/^          enum:$/.test(line)) { prop.enumList = true; prop.enum = []; }
        else if (prop.enumList) {
          const item = line.match(/^            - (\S+)$/);
          if (item) prop.enum.push(item[1]); else prop.enumList = false;
        }
        const en = line.match(/^          enum: \[(.+)\]$/);
        if (en) prop.enum = en[1].split(',').map((v) => v.trim().replace(/^'|'$/g, ''));
        const ref = line.match(/^\s+\$ref: '#\/components\/schemas\/([A-Za-z0-9_]+)'$/);
        if (ref) prop.ref = ref[1];
        if (/^          items:$/.test(line)) prop.items = true;
      }
    }
  }
  return schemas;
}

/** Extract operations: [{ method, path, operationId }] in document order. */
function parseOperations(text) {
  const ops = [];
  let path = null;
  let method = null;
  for (const line of text.split('\n')) {
    const pathMatch = line.match(/^  (\/\S+):$/);
    if (pathMatch) { path = pathMatch[1]; continue; }
    const methodMatch = line.match(/^    (get|post|put|patch|delete):$/);
    if (methodMatch && path) { method = methodMatch[1]; continue; }
    const opMatch = line.match(/^      operationId: (\S+)$/);
    if (opMatch && path && method) {
      ops.push({ method, path, operationId: opMatch[1] });
      method = null;
    }
  }
  return ops;
}

function tsType(prop) {
  if (prop.enum) {
    return prop.enum
      .map((v) => (/^\d+$/.test(v) ? v : v === 'true' || v === 'false' ? v : `'${v}'`))
      .join(' | ');
  }
  if (prop.ref) return prop.items ? `${prop.ref}[]` : prop.ref;
  switch (prop.type) {
    case 'string': return 'string';
    case 'integer': case 'number': return 'number';
    case 'boolean': return 'boolean';
    case 'array': return 'unknown[]';
    default: return 'Record<string, unknown>';
  }
}

const schemas = parseSchemas(yaml);
const operations = parseOperations(yaml);

const out = [];
out.push('/**');
out.push(' * GENERATED from docs/api/payout-openapi.yaml by');
out.push(' * packages/payout-client/scripts/generate.mjs. Do not edit by hand;');
out.push(' * regenerate instead. CI fails when this file is stale.');
out.push(' */');
out.push('');
out.push(`export const PAYOUT_API_CONTRACT_VERSION = '${version}';`);
out.push('');
for (const [name, schema] of Object.entries(schemas)) {
  out.push(`export interface ${name} {`);
  for (const prop of schema.props) {
    const optional = schema.required.has(prop.name) ? '' : '?';
    out.push(`  ${prop.name}${optional}: ${tsType(prop)};`);
  }
  out.push('}');
  out.push('');
}
out.push('export interface PayoutOperation {');
out.push('  method: string;');
out.push('  path: string;');
out.push('  operationId: string;');
out.push('}');
out.push('');
out.push('export const PAYOUT_OPERATIONS: readonly PayoutOperation[] = [');
for (const op of operations) {
  out.push(`  { method: '${op.method}', path: '${op.path}', operationId: '${op.operationId}' },`);
}
out.push('];');
out.push('');

const generated = out.join('\n');
if (process.argv.includes('--check')) {
  let committed = '';
  try { committed = readFileSync(outPath, 'utf8'); } catch { /* missing = stale */ }
  if (committed !== generated) {
    console.error('generated payout client is stale; run: node packages/payout-client/scripts/generate.mjs');
    process.exit(1);
  }
  console.log('generated payout client is up to date');
} else {
  writeFileSync(outPath, generated);
  console.log(`wrote ${outPath} (contract ${version}, ${operations.length} operations)`);
}
