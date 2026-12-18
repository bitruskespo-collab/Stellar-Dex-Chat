export interface PublicHoliday {
  date: string;
  name: string;
}

export interface PayoutDelayExplanation {
  delayed: boolean;
  reason: 'none' | 'weekend' | 'public_holiday';
  nextBusinessDate: string;
  message: string;
}

function toUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isWeekendUtc(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

export function explainPayoutDelay(
  submittedAt: Date,
  holidays: readonly PublicHoliday[] = [],
): PayoutDelayExplanation {
  const holidayMap = new Map<string, string>();
  for (const h of holidays) {
    holidayMap.set(h.date, h.name);
  }

  const startKey = toUtcDateKey(submittedAt);
  const startHoliday = holidayMap.get(startKey);
  const startWeekend = isWeekendUtc(submittedAt);

  if (!startHoliday && !startWeekend) {
    return {
      delayed: false,
      reason: 'none',
      nextBusinessDate: startKey,
      message: 'Payout is scheduled for standard business-day settlement.',
    };
  }

  const cursor = new Date(
    Date.UTC(
      submittedAt.getUTCFullYear(),
      submittedAt.getUTCMonth(),
      submittedAt.getUTCDate(),
    ),
  );
  for (let i = 0; i < 14; i += 1) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const key = toUtcDateKey(cursor);
    if (!isWeekendUtc(cursor) && !holidayMap.has(key)) {
      const reason = startHoliday ? 'public_holiday' : 'weekend';
      const detail = startHoliday
        ? `Banking rails are closed for ${startHoliday}.`
        : 'Banking rails do not settle on weekends.';
      return {
        delayed: true,
        reason,
        nextBusinessDate: key,
        message: `${detail} Settlement resumes on ${key}.`,
      };
    }
  }

  return {
    delayed: true,
    reason: startHoliday ? 'public_holiday' : 'weekend',
    nextBusinessDate: toUtcDateKey(cursor),
    message: 'Settlement will resume on the next available banking day.',
  };
}
