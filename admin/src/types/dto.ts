export interface AdminLoginRequest {
  identifier?: string;
  login_id?: string;
  password: string;
}

export interface UserSummary {
  user_id: string;
  login_id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'GUARDIAN';
  status: 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN';
  created_at: string;
  last_login_at: string | null;
}

export interface AdminLoginResponse {
  user: UserSummary;
}

export interface AdminSessionResponse {
  authenticated: boolean;
  user: UserSummary | null;
}

export interface AdminOverviewResponse {
  totalSubjects: number;
  totalGuardians: number;
  alertsToday: number;
  falsePositivesHandled: number;
  unacknowledgedEventsToday: number;
  highRiskEventsToday: number;
  lastUpdatedAt: string;
  totals?: {
    subjects: number;
    guardians: number;
  };
}

export interface AdminEventItem {
  eventId: string | null;
  analysisId: number | null;
  sourceType: 'event' | 'analysis' | 'notification' | 'unknown';
  eventType: string;
  riskLevel: string | null;
  confidence: number | null;
  occurredAt: string;
  subjectId: number | string | null;
  subjectName: string | null;
  ackAt?: string | null;
}

export type AdminEventListResponse = AdminEventItem[];

export interface AdminEventHistoryResponse {
  items: AdminEventItem[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminTriageItem {
  subjectId: number | string;
  subjectName: string;
  score: number;
  statusLabel: 'DANGER' | 'WARNING' | 'ALERT' | 'NORMAL' | string;
  lastEventAt: string | null;
  lastEventType: string | null;
}

export type AdminTriageListResponse = AdminTriageItem[];

export interface AdminTargetItem {
  subjectId: number | string;
  name: string;
  age: number | null;
  gender: string | null;
  createdAt: string;
  guardian_summary: {
    guardian_count: number;
    has_main_guardian: boolean;
    main_guardian: {
      user_id: number;
      name: string;
      phone: string | null;
    } | null;
    status_label: 'OK' | 'NO_GUARDIAN' | 'NO_MAIN_GUARDIAN' | 'PHONE_MISSING' | string;
  };
}

export type AdminTargetListResponse = AdminTargetItem[];

export interface AdminStatisticsSeriesItem {
  label: string;
  fall: number;
  wander: number;
  inactive: number;
  total: number;
}

export interface AdminStatisticsResponse {
  period: 'day' | 'week' | 'month';
  series: AdminStatisticsSeriesItem[];
}

export interface FalsePositiveItem {
  report_id: number;
  subject_id: number | null;
  reporter_user_id: number | null;
  notification_id: number | null;
  event_id: number | null;
  reason_code: string | null;
  status: string;
  comment: string | null;
  action_note: string | null;
  resolved_by_admin_id: number | null;
  reported_at: string;
  resolved_at: string | null;
  created_at: string;
  reported_by_name?: string | null;
  resolved_by_admin_name?: string | null;
}

export interface FalsePositiveListResponse {
  items: FalsePositiveItem[];
}

export interface SubjectStatusActiveEvent {
  event_id: number;
  event_type: 'FALL' | 'INACTIVE' | 'WANDER';
  risk_level: string | null;
  confidence: number | null;
  occurred_at: string | null;
  message: string;
  ack_at: string | null;
}

export interface SubjectStatusResponse {
  subject_id: number;
  status: 'DANGER' | 'WARN' | 'NORMAL';
  last_detected_at: string | null;
  recent_event_type: 'FALL' | 'INACTIVE' | 'WANDER' | null;
  active_event: SubjectStatusActiveEvent | null;
}
