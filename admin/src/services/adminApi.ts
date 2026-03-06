import apiClient from '../lib/apiClient';
import type {
  AdminEventHistoryResponse,
  AdminEventListResponse,
  AdminLoginRequest,
  AdminLoginResponse,
  AdminOverviewResponse,
  AdminSessionResponse,
  AdminStatisticsResponse,
  SubjectStatusResponse,
  AdminTargetListResponse,
  AdminTriageListResponse,
  FalsePositiveItem,
  FalsePositiveListResponse,
} from '../types/dto';

const ADMIN_TOKEN_STORAGE_KEY = 'admin_token';

function setAdminTokenFromPayload(payload: unknown): void {
  if (typeof window === 'undefined') return;
  const source = payload as { token?: unknown; accessToken?: unknown; access_token?: unknown; user?: { user_id?: unknown } } | null;
  const raw =
    source?.token ??
    source?.accessToken ??
    source?.access_token ??
    (source?.user?.user_id ? `session:${String(source.user.user_id)}` : '');
  const token = String(raw || '').trim();
  if (token) {
    window.localStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
  }
}

function clearAdminToken(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
}

function toError(error: unknown, fallback: string): Error {
  const casted = error as { response?: { data?: { message?: string; error?: string } }; message?: string };
  return new Error(casted?.response?.data?.message ?? casted?.response?.data?.error ?? casted?.message ?? fallback);
}

function normalizeOverview(raw: any): AdminOverviewResponse {
  const totalSubjects = Number(raw?.totalSubjects ?? raw?.subjectCount ?? raw?.targetsCount ?? raw?.totals?.subjects ?? 0);
  const totalGuardians = Number(raw?.totalGuardians ?? raw?.guardianCount ?? raw?.totals?.guardians ?? 0);
  const alertsToday = Number(raw?.alertsToday ?? 0);
  const falsePositivesHandled = Number(raw?.falsePositivesHandled ?? 0);
  const unacknowledgedEventsToday = Number(raw?.unacknowledgedEventsToday ?? raw?.unconfirmedEventsToday ?? raw?.highRiskEventsToday ?? 0);
  const highRiskEventsToday = Number(raw?.highRiskEventsToday ?? 0);
  const lastUpdatedAt = raw?.lastUpdatedAt ? String(raw.lastUpdatedAt) : new Date().toISOString();

  return {
    totalSubjects,
    totalGuardians,
    alertsToday,
    falsePositivesHandled,
    unacknowledgedEventsToday,
    highRiskEventsToday,
    lastUpdatedAt,
    totals: {
      subjects: totalSubjects,
      guardians: totalGuardians,
    },
  };
}

export async function adminLogin(payload: AdminLoginRequest): Promise<AdminLoginResponse> {
  try {
    const identifier = String(payload.identifier ?? payload.login_id ?? '').trim();
    const response = await apiClient.post<AdminLoginResponse>('/api/auth/login', {
      identifier,
      password: String(payload.password || ''),
    });
    setAdminTokenFromPayload(response.data);
    return response.data;
  } catch (error) {
    clearAdminToken();
    throw toError(error, '로그인에 실패했습니다.');
  }
}

export async function getMe(): Promise<AdminSessionResponse> {
  try {
    const response = await apiClient.get<AdminSessionResponse>('/api/auth/me', {
      headers: {
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
      },
    });
    return response.data;
  } catch (error) {
    throw toError(error, '세션 확인에 실패했습니다.');
  }
}

export async function adminLogout(): Promise<void> {
  try {
    await apiClient.post('/api/auth/logout');
  } catch (error) {
    throw toError(error, '로그아웃에 실패했습니다.');
  } finally {
    clearAdminToken();
  }
}

export async function getAdminOverview(): Promise<AdminOverviewResponse> {
  try {
    const response = await apiClient.get('/api/admin/dashboard/summary');
    return normalizeOverview(response.data);
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 404) {
      try {
        const fallback = await apiClient.get('/api/admin/overview');
        return normalizeOverview(fallback.data);
      } catch (fallbackError) {
        throw toError(fallbackError, '관리자 개요를 불러오지 못했습니다.');
      }
    }
    throw toError(error, '관리자 개요를 불러오지 못했습니다.');
  }
}

export async function getAdminEvents(): Promise<AdminEventListResponse> {
  try {
    const response = await apiClient.get<AdminEventListResponse>('/api/admin/events', { params: { limit: 50 } });
    return response.data;
  } catch {
    return [];
  }
}

export async function getAdminEventHistory(params: {
  from?: string;
  to?: string;
  type?: string;
  page?: number;
  pageSize?: number;
}): Promise<AdminEventHistoryResponse> {
  try {
    const response = await apiClient.get<AdminEventHistoryResponse>('/api/admin/events', { params });
    return response.data;
  } catch {
    return {
      items: [],
      page: Number(params.page || 1),
      pageSize: Number(params.pageSize || 20),
      total: 0,
    };
  }
}

export async function getAdminTriage(limit = 100): Promise<AdminTriageListResponse> {
  try {
    const response = await apiClient.get<AdminTriageListResponse>('/api/admin/triage', { params: { limit } });
    return response.data;
  } catch {
    return [];
  }
}

export async function getAdminTargets(): Promise<AdminTargetListResponse> {
  try {
    const response = await apiClient.get<AdminTargetListResponse>('/api/admin/targets');
    return response.data;
  } catch {
    return [];
  }
}

export async function getSubjectStatus(subjectId: number | string): Promise<SubjectStatusResponse> {
  try {
    const response = await apiClient.get<SubjectStatusResponse>(`/api/subjects/${subjectId}/status`);
    return response.data;
  } catch (error) {
    throw toError(error, '대상자 현재 상태를 불러오지 못했습니다.');
  }
}

export async function ackEvent(eventId: number | string, ackNote?: string | null): Promise<void> {
  try {
    await apiClient.post(`/api/events/${eventId}/ack`, {
      ack_note: ackNote ?? null,
    });
  } catch (error) {
    throw toError(error, '이벤트 확인 처리에 실패했습니다.');
  }
}

export async function getAdminStatistics(period: 'day' | 'week' | 'month'): Promise<AdminStatisticsResponse> {
  try {
    const response = await apiClient.get<AdminStatisticsResponse>('/api/admin/statistics', { params: { period } });
    return response.data;
  } catch (error) {
    throw toError(error, '통계 데이터를 불러오지 못했습니다.');
  }
}

export async function getFalsePositives(status?: string): Promise<FalsePositiveItem[]> {
  try {
    const response = await apiClient.get<FalsePositiveListResponse>('/api/false-positives', {
      params: status ? { status } : undefined,
    });
    return response.data.items || [];
  } catch (error) {
    throw toError(error, '오탐 처리 목록을 불러오지 못했습니다.');
  }
}

export async function updateFalsePositive(fpId: number, payload: { status?: string; action_note?: string }): Promise<void> {
  try {
    await apiClient.patch(`/api/false-reports/${fpId}/resolve`, payload);
  } catch (error) {
    throw toError(error, '오탐 처리 상태 변경에 실패했습니다.');
  }
}
