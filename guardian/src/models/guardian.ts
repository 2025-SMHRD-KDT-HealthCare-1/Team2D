import { EVENT_TYPE_LABELS, getGuardianEventTypeLabel, normalizeGuardianEventType, type GuardianEventType } from '../lib/eventTypes';

export interface SubjectModel {
  subject_id: string;
  name: string;
  age: number | null;
  birth_date: string | null;
  gender: 'M' | 'F' | 'U' | null;
  phone: string | null;
  emergency_phone: string | null;
  webcam_index: number | null;
  webcam_label: string | null;
}

export type GuardianRiskLevel = 'DANGER' | 'WARN' | 'NORMAL';

export interface GuardianEventItem {
  id: string;
  subject_id: string;
  type: GuardianEventType | 'UNKNOWN';
  risk: GuardianRiskLevel;
  occurred_at: string;
  read: boolean;
  confidence: number | null;
  meta: Record<string, unknown>;
  title: string;
  description: string;
  notification_id: string | null;
  event_id: string | null;
  source: 'notification' | 'event' | 'socket';
}

function normalizeRisk(value: unknown, type: GuardianEventType | 'UNKNOWN'): GuardianRiskLevel {
  const normalized = String(value || '').trim().toUpperCase();
  if (['HIGH', 'DANGER', 'CRITICAL'].includes(normalized)) return 'DANGER';
  if (['MEDIUM', 'WARN', 'WARNING', 'ALERT', 'LOW'].includes(normalized)) return 'WARN';
  return 'NORMAL';
}

function normalizeOccurredAt(value: unknown): string {
  const parsed = new Date(String(value || new Date().toISOString()));
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();
  return parsed.toISOString();
}

function toNullableString(value: unknown): string | null {
  const next = String(value || '').trim();
  return next ? next : null;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildDescription(type: GuardianEventType | 'UNKNOWN', risk: GuardianRiskLevel): string {
  if (type === 'FALL') return risk === 'DANGER' ? '낙상이 감지되었습니다.' : '낙상 징후가 감지되었습니다.';
  if (type === 'WANDER') return '배회가 감지되었습니다.';
  if (type === 'INACTIVE') return '무활동이 감지되었습니다.';
  return '이상 이벤트가 감지되었습니다.';
}

function buildTitle(type: GuardianEventType | 'UNKNOWN'): string {
  return type === 'UNKNOWN' ? '이벤트' : EVENT_TYPE_LABELS[type];
}

function sanitizeText(value: unknown, fallback: string): string {
  const text = String(value || '').trim();
  if (!text) return fallback;
  if (/detected/i.test(text)) return fallback;
  return text;
}

function getPriority(item: GuardianEventItem): number {
  const riskScore = item.risk === 'DANGER' ? 3 : item.risk === 'WARN' ? 2 : 1;
  const readScore = item.read ? 0 : 1;
  const sourceScore = item.source === 'notification' ? 2 : item.source === 'socket' ? 1 : 0;
  return riskScore * 100 + readScore * 10 + sourceScore;
}

export function getEventTypeLabel(type: GuardianEventType | 'UNKNOWN'): string {
  return getGuardianEventTypeLabel(type);
}

export function mapSubject(row: any): SubjectModel {
  return {
    subject_id: String(row.subject_id ?? row.subjectId ?? row.targetId ?? ''),
    name: String(row.name ?? row.subject_name ?? ''),
    age: toNullableNumber(row.age),
    birth_date: toNullableString(row.birth_date ?? row.birthDate),
    gender: row.gender === 'M' || row.gender === 'F' || row.gender === 'U' ? row.gender : null,
    phone: toNullableString(row.phone ?? row.tel ?? row.mobile),
    emergency_phone: toNullableString(row.emergency_phone ?? row.emergencyPhone ?? row.guardian_phone),
    webcam_index: toNullableNumber(row.webcam_index ?? row.webcamIndex),
    webcam_label: toNullableString(row.webcam_label ?? row.webcamLabel),
  };
}

export function mapNotification(row: any): GuardianEventItem {
  const type = normalizeGuardianEventType(row.type ?? row.event_type ?? row.alert_type);
  const risk = normalizeRisk(row.risk_level ?? row.severity ?? row.riskLevel, type);
  const fallbackDescription = buildDescription(type, risk);
  return {
    id: String(row.id ?? row.notification_id ?? row.notificationId ?? ''),
    subject_id: String(row.subject_id ?? row.subjectId ?? ''),
    type,
    risk,
    occurred_at: normalizeOccurredAt(row.occurred_at ?? row.created_at ?? row.analyzed_at ?? row.sent_at),
    read: Boolean(row.read ?? row.is_read ?? row.isRead),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
    title: sanitizeText(row.title, buildTitle(type)),
    description: sanitizeText(row.description ?? row.message, fallbackDescription),
    notification_id: String(row.notification_id ?? row.notificationId ?? row.id ?? ''),
    event_id:
      row.event_id || row.eventId || row.analysis_id || row.analysisId
        ? String(row.event_id ?? row.eventId ?? row.analysis_id ?? row.analysisId)
        : null,
    source: 'notification',
  };
}

export function mapEvent(row: any): GuardianEventItem {
  const type = normalizeGuardianEventType(row.type ?? row.event_type ?? row.eventType);
  const risk = normalizeRisk(row.risk_level ?? row.riskLevel, type);
  const fallbackDescription = buildDescription(type, risk);
  const isAcknowledged = Boolean(row.ack_at ?? row.ackAt);
  return {
    id: String(row.id ?? row.event_id ?? row.eventId ?? row.analysis_id ?? ''),
    subject_id: String(row.subject_id ?? row.subjectId ?? ''),
    type,
    risk,
    occurred_at: normalizeOccurredAt(row.occurred_at ?? row.occurredAt),
    read: Boolean(row.read ?? row.is_read ?? isAcknowledged),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
    title: sanitizeText(row.title, buildTitle(type)),
    description: sanitizeText(row.description ?? row.message, fallbackDescription),
    notification_id: row.notification_id ? String(row.notification_id) : null,
    event_id: String(row.event_id ?? row.eventId ?? row.id ?? row.analysis_id ?? ''),
    source: 'event',
  };
}

export function mapSocketEvent(row: any): GuardianEventItem {
  const mapped = mapEvent(row);
  return {
    ...mapped,
    source: 'socket',
    notification_id: row.notification_id ? String(row.notification_id) : mapped.notification_id,
    read: false,
  };
}

export function compareByOccurredAtDesc(a: GuardianEventItem, b: GuardianEventItem): number {
  return String(b.occurred_at).localeCompare(String(a.occurred_at));
}

function normalizeIsoSecond(value: string): string {
  const parsed = new Date(String(value || ''));
  if (Number.isNaN(parsed.getTime())) return String(value || '');
  return parsed.toISOString().slice(0, 19);
}

function buildSemanticEventKey(item: GuardianEventItem): string {
  return [
    item.subject_id || '',
    item.type || 'UNKNOWN',
    item.risk || 'NORMAL',
    normalizeIsoSecond(item.occurred_at),
  ].join('|');
}

export function dedupeEvents(items: GuardianEventItem[]): GuardianEventItem[] {
  const map = new Map<string, GuardianEventItem>();
  const semanticKeyToPrimaryKey = new Map<string, string>();

  for (const item of items) {
    const key = item.notification_id || item.event_id || item.id;
    const semanticKey = buildSemanticEventKey(item);
    const linkedKey = semanticKeyToPrimaryKey.get(semanticKey);
    const targetKey = linkedKey || key;
    const existing = map.get(targetKey);

    if (!existing || getPriority(item) >= getPriority(existing)) {
      map.set(targetKey, item);
      semanticKeyToPrimaryKey.set(semanticKey, targetKey);
      if (linkedKey && linkedKey !== key) {
        map.delete(key);
      }
    } else if (!linkedKey) {
      semanticKeyToPrimaryKey.set(semanticKey, targetKey);
    }
  }
  return Array.from(map.values()).sort(compareByOccurredAtDesc);
}

export function getStatusFromEvents(items: GuardianEventItem[]): GuardianRiskLevel {
  const latest = items[0];
  return latest?.risk || 'NORMAL';
}
