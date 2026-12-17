import { NextRequest, NextResponse } from 'next/server';
import {
  sandboxCallback,
  sandboxInitiate,
  sandboxQuote,
  sandboxReset,
  sandboxStatus,
} from '@/lib/integrations/sandboxPayout';

/**
 * Sandbox payout API (#479): synthetic quote/initiate/callback/status/reset.
 * Requires an sbx_ credential; production credentials are refused and
 * sandbox records never reach production providers or databases.
 */
export async function POST(request: NextRequest) {
  try {
    const workspaceId = request.headers.get('x-workspace-id') ?? '';
    const credential = request.headers.get('x-sandbox-credential');
    const body = await request.json();
    switch (body.action) {
      case 'quote':
        return NextResponse.json(
          { payout: sandboxQuote({ workspaceId, credential, amountMinor: body.amountMinor, currency: body.currency ?? 'NGN' }) },
          { status: 201 },
        );
      case 'initiate':
        return NextResponse.json({ payout: sandboxInitiate({ workspaceId, credential, payoutId: body.payoutId }) });
      case 'callback':
        return NextResponse.json({ payout: sandboxCallback({ workspaceId, credential, payoutId: body.payoutId, outcome: body.outcome }) });
      case 'status':
        return NextResponse.json({ payout: sandboxStatus({ workspaceId, credential, payoutId: body.payoutId }) });
      case 'reset':
        return NextResponse.json(sandboxReset({ workspaceId, credential }));
      default:
        return NextResponse.json(
          { error: 'Unsupported action. Supported: quote, initiate, callback, status, reset' },
          { status: 400 },
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
