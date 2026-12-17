import { NextRequest, NextResponse } from 'next/server';
import { checkSandboxAccess, sandboxDataset } from '@/lib/payout/sandbox';

/**
 * Reset the caller's synthetic sandbox namespace (issue #481).
 * Sandbox-only; auditable; cannot delete production data (in-memory
 * synthetic store only). Body: { "namespace": "my-integration-run" }.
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

  let namespace = '';
  try {
    const body = (await request.json()) as { namespace?: unknown };
    namespace = typeof body.namespace === 'string' ? body.namespace : '';
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'JSON body required.' } },
      { status: 400 },
    );
  }

  try {
    const audit = await sandboxDataset.reset(
      namespace,
      request.headers.get('x-sandbox-actor') ?? 'sandbox-integrator',
      process.env,
      token,
    );
    return NextResponse.json(
      { reset: true, audit, data: sandboxDataset.get(namespace) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: {
          code: 'SANDBOX_RESET_REJECTED',
          message: error instanceof Error ? error.message : 'Reset rejected.',
        },
      },
      { status: 400 },
    );
  }
}
