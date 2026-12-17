import { NextRequest, NextResponse } from 'next/server';
import {
  checkSandboxAccess,
  isSandboxScenarioName,
  runSandboxScenario,
  SANDBOX_SCENARIO_NAMES,
} from '@/lib/payout/sandbox';

/**
 * Deterministic provider scenarios (issue #480).
 * POST { "scenario": "success"|"delayed-completion"|"rejection"|
 *        "timeout-ambiguity", "idempotencyKey": "<uuid>" }
 * Sandbox-only; every run returns the documented state sequence.
 */
export async function POST(request: NextRequest) {
  const token = request.headers.get('x-sandbox-token');
  const access = checkSandboxAccess(process.env, token);
  if (!access.allowed) {
    return NextResponse.json(
      { error: { code: access.code, message: access.message } },
      { status: access.status },
    );
  }

  let scenario: unknown;
  let idempotencyKey: unknown;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    scenario = body.scenario;
    idempotencyKey = body.idempotencyKey;
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'JSON body required.' } },
      { status: 400 },
    );
  }

  if (!isSandboxScenarioName(scenario)) {
    return NextResponse.json(
      {
        error: {
          code: 'UNKNOWN_SCENARIO',
          message: `scenario must be one of: ${SANDBOX_SCENARIO_NAMES.join(', ')}`,
        },
      },
      { status: 400 },
    );
  }
  if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    return NextResponse.json(
      { error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'idempotencyKey is required.' } },
      { status: 400 },
    );
  }

  return NextResponse.json(
    runSandboxScenario(scenario, idempotencyKey, process.env, token),
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
