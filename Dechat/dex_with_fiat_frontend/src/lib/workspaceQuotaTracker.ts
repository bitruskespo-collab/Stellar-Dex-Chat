export interface ProviderQuotaSnapshot {
  workspaceId: string;
  provider: string;
  used: number;
  limit: number;
  remaining: number;
  utilizationRatio: number;
  status: 'ok' | 'warning' | 'exceeded';
}

export class WorkspaceQuotaTracker {
  private readonly usage = new Map<string, number>();

  constructor(private readonly warningThreshold: number = 0.8) {}

  private key(workspaceId: string, provider: string): string {
    return `${workspaceId.trim()}::${provider.trim().toLowerCase()}`;
  }

  recordConsumption(
    workspaceId: string,
    provider: string,
    units: number,
    limit: number,
  ): ProviderQuotaSnapshot {
    if (!Number.isFinite(units) || units < 0) {
      throw new Error('Quota units must be non-negative');
    }
    if (!Number.isFinite(limit) || limit <= 0) {
      throw new Error('Quota limit must be positive');
    }

    const k = this.key(workspaceId, provider);
    const used = (this.usage.get(k) ?? 0) + units;
    this.usage.set(k, used);

    const remaining = Math.max(0, limit - used);
    const utilizationRatio = used / limit;
    const status =
      used >= limit
        ? 'exceeded'
        : utilizationRatio >= this.warningThreshold
          ? 'warning'
          : 'ok';

    return {
      workspaceId,
      provider: provider.trim().toLowerCase(),
      used,
      limit,
      remaining,
      utilizationRatio,
      status,
    };
  }
}
