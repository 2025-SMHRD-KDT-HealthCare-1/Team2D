export const EVENT_TYPE_LABELS: Record<string, string> = {
  FALL: '낙상',
  WANDER: '배회',
  INACTIVE: '무활동',
};

export function toEventTypeLabel(eventType?: string | null): string {
  const normalized = String(eventType || '').trim().toUpperCase();
  if (!normalized) return '-';
  return EVENT_TYPE_LABELS[normalized] ?? normalized;
}
