export function toRiskLevelLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    NORMAL: '정상',
    LOW: '관찰',
    ALERT: '관찰',
    MEDIUM: '주의',
    WARNING: '주의',
    WARN: '주의',
    HIGH: '응급',
    CRITICAL: '응급',
    DANGER: '응급',
  };
  return map[key] ?? key;
}

export function toTriageStatusLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    NORMAL: '정상',
    ALERT: '관찰',
    WARNING: '주의',
    WARN: '주의',
    DANGER: '응급',
    CRITICAL: '응급',
  };
  return map[key] ?? key;
}

export function toOnlineStatusLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    ONLINE: '온라인',
    OFFLINE: '오프라인',
  };
  return map[key] ?? key;
}

export function toHealthStatusLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    NORMAL: '정상',
    ALERT: '관찰',
    WARNING: '주의',
    WARN: '주의',
    DANGER: '응급',
    CRITICAL: '응급',
    OFFLINE: '오프라인',
  };
  return map[key] ?? key;
}

export function toFalsePositiveStatusLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    PENDING: '접수됨',
    IN_REVIEW: '확인 중',
    RESOLVED: '처리 완료',
    REJECTED: '정상 알림으로 유지',
    CONFIRMED: '처리 완료',
  };
  return map[key] ?? key;
}

export function toFalsePositiveReasonLabel(value?: string | null): string {
  const key = String(value || '').trim().toUpperCase();
  if (!key) return '-';
  const map: Record<string, string> = {
    NOT_FALL: '낙상 아님',
    NORMAL_ACTIVITY: '행동 정상',
    CAMERA_ANGLE: '카메라 각도',
    OCCLUSION: '가림',
    OTHER: '기타',
  };
  return map[key] ?? value ?? '-';
}
