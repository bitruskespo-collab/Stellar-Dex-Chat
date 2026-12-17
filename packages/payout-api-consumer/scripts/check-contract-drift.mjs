// #465: fail CI when package models drift from docs/api/payout-openapi.yaml.
// Dependency-free, offline, no provider credentials.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTRACT_VERSION, PAYOUT_SCHEMAS } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const yaml = readFileSync(join(here, "../../../docs/api/payout-openapi.yaml"), "utf8");
const pkg = JSON.parse(readFileSync(join(here, "../package.json"), "utf8"));
const problems = [];

const version = yaml.match(/^\s+version:\s*(\S+)\s*$/m)?.[1];
if (version !== CONTRACT_VERSION) problems.push(`contract version ${version} != package ${CONTRACT_VERSION}`);
if (pkg.version !== CONTRACT_VERSION) problems.push(`package.json ${pkg.version} != contract ${CONTRACT_VERSION}`);

for (const [name, schema] of Object.entries(PAYOUT_SCHEMAS)) {
  if (name === "ErrorResponse") continue; // documented in API reference, not a named OpenAPI schema
  const block = yaml.split(new RegExp(`^\\s{4}${name}:`, "m"))[1];
  if (!block) { problems.push(`${name} missing from OpenAPI`); continue; }
  const requiredBlock = block.match(/required:\n((?:\s+- .+\n)+)/)?.[1] ?? "";
  const required = [...requiredBlock.matchAll(/- (\S+)/g)].map((m) => m[1]);
  if (JSON.stringify(required) !== JSON.stringify(schema.required)) {
    problems.push(`${name} required drift: openapi=${required} package=${schema.required}`);
  }
  for (const [field, allowed] of Object.entries(schema.enums)) {
    for (const value of allowed) {
      if (!new RegExp(`enum: \\[[^\\]]*\\b${value}\\b`).test(block)) {
        problems.push(`${name}.${field} enum value ${value} missing from OpenAPI`);
      }
    }
  }
}
if (problems.length) { console.error("Contract drift detected:\n" + problems.join("\n")); process.exit(1); }
console.log(`No contract drift: package ${pkg.version} matches OpenAPI ${version}.`);
