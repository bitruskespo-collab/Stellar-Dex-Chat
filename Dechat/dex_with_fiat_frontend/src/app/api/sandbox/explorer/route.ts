import { NextRequest, NextResponse } from 'next/server';
import {
  buildExplorerModel,
  checkSandboxAccess,
  PAYOUT_API_CONTRACT_DESCRIPTOR,
} from '@/lib/payout/sandbox';

/**
 * Development-only payout API contract explorer (issue #483).
 * Disabled (404) in production unless explicitly enabled + token-protected.
 * Serves a model derived from the published OpenAPI contract; no entered
 * secret is accepted, stored, or echoed by this route.
 */
export async function GET(request: NextRequest) {
  const access = checkSandboxAccess(
    process.env,
    request.headers.get('x-sandbox-token'),
  );
  if (!access.allowed) {
    return NextResponse.json(
      { error: { code: access.code, message: access.message } },
      { status: access.status },
    );
  }
  return NextResponse.json(
    { mode: access.mode, explorer: buildExplorerModel(PAYOUT_API_CONTRACT_DESCRIPTOR) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
