export const EVENT_TYPE_LABELS: Record<string, string> = {
  FALL: '낙상',
  WANDER: '배회',
  INACTIVE: '무활동',
};

export type GuardianEventType = keyof typeof EVENT_TYPE_LABELS;

export function normalizeGuardianEventType(value: unknown): GuardianEventType | 'UNKNOWN' {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'FALL' || normalized === 'WANDER' || normalized === 'INACTIVE') {
    return normalized;
  }
  return 'UNKNOWN';
}

export function getGuardianEventTypeLabel(value: unknown): string {
  const normalized = normalizeGuardianEventType(value);
  return normalized === 'UNKNOWN' ? '이벤트' : EVENT_TYPE_LABELS[normalized];
}
