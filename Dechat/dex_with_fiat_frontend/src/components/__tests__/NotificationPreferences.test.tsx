import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import NotificationPreferences from '../NotificationPreferences';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences as Prefs,
} from '@/lib/notifications/preferences';
import { derivePushStatus } from '@/lib/notifications/pushSubscription';

const blockedPush = derivePushStatus({
  supported: true,
  permission: 'denied',
  hasSubscription: false,
});

function setup(value: Prefs = structuredClone(DEFAULT_NOTIFICATION_PREFERENCES)) {
  const onChange = vi.fn();
  const onPushRecoveryAction = vi.fn();
  render(
    <NotificationPreferences
      value={value}
      onChange={onChange}
      pushStatus={blockedPush}
      onPushRecoveryAction={onPushRecoveryAction}
    />,
  );
  return { onChange, onPushRecoveryAction };
}

describe('NotificationPreferences accessibility (#458, #459)', () => {
  it('labels every channel, digest and quiet-hour control', () => {
    setup();
    expect(screen.getByLabelText('In-app notifications')).toBeInTheDocument();
    expect(screen.getByLabelText('Email notifications')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Push notifications on this device'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Digest frequency')).toBeInTheDocument();
    expect(screen.getByLabelText('Quiet hours start')).toBeDisabled();
    expect(screen.getByLabelText('Quiet hours end')).toBeDisabled();
  });

  it('is operable keyboard-only and announces changes', async () => {
    const user = userEvent.setup();
    const { onChange } = setup();
    await user.tab();
    expect(screen.getByLabelText('In-app notifications')).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        channels: expect.objectContaining({ in_app: false }),
      }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'In-app notifications disabled.',
    );
  });

  it('announces validation errors and marks inputs invalid', () => {
    setup({
      ...structuredClone(DEFAULT_NOTIFICATION_PREFERENCES),
      quietHours: { enabled: true, start: '22:00', end: '22:00' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Quiet hours start and end must be different times.',
    );
    expect(screen.getByLabelText('Quiet hours start')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('never claims push is enabled when blocked, and offers recovery', async () => {
    const user = userEvent.setup();
    const { onPushRecoveryAction } = setup();
    expect(screen.getByText(/Push blocked on this device/)).toBeInTheDocument();
    expect(screen.queryByText(/Push enabled/)).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Re-check push status' }),
    );
    expect(onPushRecoveryAction).toHaveBeenCalledWith('retry');
  });
});
