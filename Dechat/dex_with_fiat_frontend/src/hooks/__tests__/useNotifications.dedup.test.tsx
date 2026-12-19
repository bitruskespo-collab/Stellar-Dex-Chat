import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { notificationDedupeStore } from '@/lib/notificationDeduplication';
import { notificationStore, useNotifications } from '../useNotifications';

/**
 * Integration tests that verify the deduplication path wired into
 * NotificationStore.addNotification().
 *
 * Each test suite gets a clean store state so tests don't interfere with each
 * other.
 */
describe('useNotifications — deduplication integration', () => {
  beforeEach(() => {
    localStorage.clear();
    // Reset the singleton notification store between tests
    notificationStore.clearNotifications();
    // Reset the singleton dedup store so each test starts fresh
    notificationDedupeStore.clear();
  });

  it('adds a notification on the first call with a payoutReference', () => {
    const { result } = renderHook(() => useNotifications());

    act(() => {
      result.current.addNotification('payout_success', 'Payout succeeded', 'REF-001');
    });

    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.notifications[0].type).toBe('payout_success');
  });

  it('suppresses a duplicate: second call with the same type + ref does NOT add a notification', () => {
    const { result } = renderHook(() => useNotifications());

    act(() => {
      result.current.addNotification('payout_success', 'Payout succeeded', 'REF-001');
    });

    expect(result.current.notifications).toHaveLength(1);

    act(() => {
      result.current.addNotification('payout_success', 'Payout succeeded again', 'REF-001');
    });

    // Store length must still be 1 — second call was suppressed
    expect(result.current.notifications).toHaveLength(1);
  });

  it('allows a distinct eventType for the same ref: payout_fail is a separate notification', () => {
    const { result } = renderHook(() => useNotifications());

    act(() => {
      result.current.addNotification('payout_success', 'Payout succeeded', 'REF-001');
    });

    act(() => {
      result.current.addNotification('payout_fail', 'Payout failed', 'REF-001');
    });

    expect(result.current.notifications).toHaveLength(2);
    const types = result.current.notifications.map((n) => n.type);
    expect(types).toContain('payout_success');
    expect(types).toContain('payout_fail');
  });

  it('always adds notifications when no payoutReference is provided (unconditional behaviour)', () => {
    const { result } = renderHook(() => useNotifications());

    act(() => {
      result.current.addNotification('tx_submit', 'Transaction submitted');
    });
    act(() => {
      result.current.addNotification('tx_submit', 'Transaction submitted');
    });
    act(() => {
      result.current.addNotification('tx_submit', 'Transaction submitted');
    });

    // All three must be present — no dedup without a payoutReference
    expect(result.current.notifications).toHaveLength(3);
  });

  it('deduplicates across two separate hook instances sharing the same store', () => {
    const { result: resultA } = renderHook(() => useNotifications());
    const { result: resultB } = renderHook(() => useNotifications());

    act(() => {
      resultA.current.addNotification('payout_success', 'Payout succeeded', 'REF-SHARED');
    });

    act(() => {
      // Second instance attempts to deliver the same event
      resultB.current.addNotification('payout_success', 'Payout succeeded', 'REF-SHARED');
    });

    // Both hooks share the same underlying store, so only one notification exists
    expect(resultA.current.notifications).toHaveLength(1);
    expect(resultB.current.notifications).toHaveLength(1);
  });
});
