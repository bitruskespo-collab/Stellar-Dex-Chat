import { NextRequest, NextResponse } from 'next/server';
import {
  createSubscription,
  listSubscriptions,
  removeSubscription,
  setSubscriptionStatus,
  verifySubscriptionOwnership,
  SUPPORTED_EVENT_TYPES,
} from '@/lib/integrations/webhookConsole';

/**
 * Integration webhook subscription console API (#476).
 * Workspace role is enforced server-side on every operation. In production
 * the role/workspace headers are derived from the authenticated session by
 * middleware, never trusted directly from the client.
 */
function ctx(request: NextRequest) {
  return {
    workspaceId: request.headers.get('x-workspace-id') ?? '',
    role: request.headers.get('x-workspace-role'),
  };
}
function fail(err: unknown) {
  const message = err instanceof Error ? err.message : 'Unknown error';
  const status = message.startsWith('Forbidden') ? 403 : 400;
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    return NextResponse.json({
      subscriptions: listSubscriptions(workspaceId, role),
      supportedEventTypes: SUPPORTED_EVENT_TYPES,
      deliverySemantics:
        'At-least-once delivery, signed payloads, bounded retries with backoff; deduplicate on event ID.',
      dataCategories:
        'Payout lifecycle metadata only (IDs, status, amounts, currency). No bank details or secrets are sent.',
    });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    const body = await request.json();
    if (body.action === 'verify') {
      return NextResponse.json({
        subscription: verifySubscriptionOwnership({
          workspaceId, role,
          subscriptionId: body.subscriptionId,
          token: body.token,
        }),
      });
    }
    return NextResponse.json(
      {
        subscription: createSubscription({
          workspaceId, role, url: body.url, eventTypes: body.eventTypes ?? [],
        }),
      },
      { status: 201 },
    );
  } catch (err) {
    return fail(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    const body = await request.json();
    return NextResponse.json({
      subscription: setSubscriptionStatus({
        workspaceId, role,
        subscriptionId: body.subscriptionId,
        status: body.status,
      }),
    });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    const subscriptionId =
      request.nextUrl.searchParams.get('subscriptionId') ?? '';
    removeSubscription({ workspaceId, role, subscriptionId });
    return NextResponse.json({ success: true });
  } catch (err) {
    return fail(err);
  }
}
