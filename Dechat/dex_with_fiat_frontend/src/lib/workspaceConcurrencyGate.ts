interface ActiveLease {
  submissionId: string;
  expiresAtMs: number;
}

export class WorkspaceConcurrencyGate {
  private readonly leases = new Map<string, Map<string, ActiveLease>>();

  constructor(
    private readonly maxConcurrentPerWorkspace: number,
    private readonly defaultLeaseMs: number = 30_000,
  ) {
    if (maxConcurrentPerWorkspace < 1) {
      throw new Error('maxConcurrentPerWorkspace must be at least 1');
    }
  }

  private pruneExpired(workspaceId: string, nowMs: number): Map<string, ActiveLease> {
    const wsLeases = this.leases.get(workspaceId) ?? new Map<string, ActiveLease>();
    for (const [id, lease] of wsLeases.entries()) {
      if (lease.expiresAtMs <= nowMs) {
        wsLeases.delete(id);
      }
    }
    this.leases.set(workspaceId, wsLeases);
    return wsLeases;
  }

  tryAcquire(
    workspaceId: string,
    submissionId: string,
    nowMs: number = Date.now(),
  ): { acquired: boolean; activeCount: number } {
    const wsLeases = this.pruneExpired(workspaceId, nowMs);
    if (wsLeases.has(submissionId)) {
      return { acquired: true, activeCount: wsLeases.size };
    }
    if (wsLeases.size >= this.maxConcurrentPerWorkspace) {
      return { acquired: false, activeCount: wsLeases.size };
    }
    wsLeases.set(submissionId, {
      submissionId,
      expiresAtMs: nowMs + this.defaultLeaseMs,
    });
    return { acquired: true, activeCount: wsLeases.size };
  }

  release(workspaceId: string, submissionId: string): void {
    this.leases.get(workspaceId)?.delete(submissionId);
  }
}
