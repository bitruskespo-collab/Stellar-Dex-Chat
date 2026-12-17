import { NextRequest, NextResponse } from 'next/server';
import {
  listDeliveryHistory,
  replayDelivery,
} from '@/lib/integrations/webhookConsole';

/** Delivery history (#477) and safe replay (#478). */
function ctx(request: NextRequest) {
  return {
    workspaceId: request.headers.get('x-workspace-id') ?? '',
    role: request.headers.get('x-workspace-role'),
  };
}
function fail(err: unknown) {
  const message = err instanceof Error ? err.message : 'Unknown error';
  const status = message.startsWith('Forbidden')
    ? 403
    : message.includes('rate limit')
      ? 429
      : 400;
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    const page = Number(request.nextUrl.searchParams.get('page') ?? 1);
    const pageSize = Number(request.nextUrl.searchParams.get('pageSize') ?? 25);
    return NextResponse.json(
      listDeliveryHistory({ workspaceId, role, page, pageSize }),
    );
  } catch (err) {
    return fail(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { workspaceId, role } = ctx(request);
    const body = await request.json();
    if (body.action !== 'replay') {
      return NextResponse.json(
        { error: 'Unsupported action. Supported actions: replay' },
        { status: 400 },
      );
    }
    return NextResponse.json({
      replay: replayDelivery({
        workspaceId, role,
        deliveryId: body.deliveryId,
        actor: body.actor,
        reason: body.reason,
      }),
    });
  } catch (err) {
    return fail(err);
  }
}
