import { describe, expect, it } from 'vitest';

import {
  MAX_INVITE_TTL_MS,
  acceptWorkspaceInvitation,
  createWorkspaceInvitation,
  resolveInvitationStatus,
} from './workspaceInviteExpiry';

describe('workspaceInviteExpiry', () => {
  it('clamps invitation TTL to MAX_INVITE_TTL_MS and transitions to expired', () => {
    const invite = createWorkspaceInvitation({
      inviteId: 'inv-1',
      workspaceId: 'ws-1',
      inviteeHandle: 'TreasuryUser',
      role: 'approver',
      nowMs: 1_000,
      ttlMs: MAX_INVITE_TTL_MS * 3,
    });

    expect(invite.expiresAtMs).toBe(1_000 + MAX_INVITE_TTL_MS);
    expect(resolveInvitationStatus(invite, 2_000)).toBe('pending');
    expect(resolveInvitationStatus(invite, invite.expiresAtMs)).toBe('expired');
  });

  it('allows accepting pending invites and rejects expired ones', () => {
    const invite = createWorkspaceInvitation({
      inviteId: 'inv-2',
      workspaceId: 'ws-1',
      inviteeHandle: 'auditor-1',
      role: 'auditor',
      nowMs: 1_000,
      ttlMs: 5_000,
    });

    const accepted = acceptWorkspaceInvitation(invite, 3_000);
    expect(accepted.status).toBe('accepted');

    expect(() => acceptWorkspaceInvitation(invite, 6_000)).toThrow(
      'Cannot accept invitation in status: expired',
    );
  });
});
