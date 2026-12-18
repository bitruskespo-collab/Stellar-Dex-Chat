export type WorkspaceInviteStatus =
  | 'pending'
  | 'accepted'
  | 'revoked'
  | 'expired';

export interface WorkspaceInvitation {
  inviteId: string;
  workspaceId: string;
  inviteeHandle: string;
  role: 'operator' | 'approver' | 'auditor';
  createdAtMs: number;
  expiresAtMs: number;
  status: WorkspaceInviteStatus;
}

export const MAX_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_INVITE_TTL_MS = 24 * 60 * 60 * 1000;

export function createWorkspaceInvitation(params: {
  inviteId: string;
  workspaceId: string;
  inviteeHandle: string;
  role: WorkspaceInvitation['role'];
  nowMs?: number;
  ttlMs?: number;
}): WorkspaceInvitation {
  const nowMs = params.nowMs ?? Date.now();
  const requestedTtl = params.ttlMs ?? DEFAULT_INVITE_TTL_MS;
  if (!Number.isFinite(requestedTtl) || requestedTtl <= 0) {
    throw new Error('Invitation TTL must be positive');
  }
  const boundedTtl = Math.min(requestedTtl, MAX_INVITE_TTL_MS);

  return {
    inviteId: params.inviteId,
    workspaceId: params.workspaceId,
    inviteeHandle: params.inviteeHandle.trim().toLowerCase(),
    role: params.role,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + boundedTtl,
    status: 'pending',
  };
}

export function resolveInvitationStatus(
  invite: WorkspaceInvitation,
  nowMs: number = Date.now(),
): WorkspaceInviteStatus {
  if (invite.status !== 'pending') {
    return invite.status;
  }
  return nowMs >= invite.expiresAtMs ? 'expired' : 'pending';
}

export function acceptWorkspaceInvitation(
  invite: WorkspaceInvitation,
  nowMs: number = Date.now(),
): WorkspaceInvitation {
  const effective = resolveInvitationStatus(invite, nowMs);
  if (effective !== 'pending') {
    throw new Error(`Cannot accept invitation in status: ${effective}`);
  }
  return { ...invite, status: 'accepted' };
}
