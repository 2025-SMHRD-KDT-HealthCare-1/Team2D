import apiClient, { withApiFallback } from '../lib/apiClient';
import { dedupeEvents, mapEvent, mapNotification, mapSubject, type GuardianEventItem, type SubjectModel } from '../models/guardian';
import type {
  FindIdRequest,
  FindIdResponse,
  FindPasswordRequest,
  FindPasswordResponse,
  HealthResponse,
  LoginRequest,
  LoginResponse,
  SessionResponse,
  SignupRequest,
  SignupResponse,
  SubjectStatusResponse,
} from '../types/dto';

const GUARDIAN_TOKEN_STORAGE_KEY = 'guardian_token';

export interface FalseReportItem {
  report_id: number;
  subject_id: number | null;
  reporter_user_id: number | null;
  notification_id: number | null;
  event_id: number | null;
  reason_code: string | null;
  comment: string | null;
  status: string;
  action_note: string | null;
  resolved_by_admin_id: number | null;
  reported_at: string;
  resolved_at: string | null;
  created_at: string;
}

function setGuardianTokenFromPayload(payload: unknown): void {
  if (typeof window === 'undefined') return;
  const source = payload as { token?: unknown; accessToken?: unknown; access_token?: unknown; user?: { user_id?: unknown } } | null;
  const raw =
    source?.token ??
    source?.accessToken ??
    source?.access_token ??
    (source?.user?.user_id ? `session:${String(source.user.user_id)}` : '');
  const token = String(raw || '').trim();
  if (token) {
    window.localStorage.setItem(GUARDIAN_TOKEN_STORAGE_KEY, token);
  }
}

function clearGuardianToken(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(GUARDIAN_TOKEN_STORAGE_KEY);
}

function toError(error: unknown, fallback: string): Error {
  const casted = error as { response?: { data?: { message?: string; error?: string } }; message?: string };
  return new Error(casted?.response?.data?.message ?? casted?.response?.data?.error ?? casted?.message ?? fallback);
}

export async function checkHealth(): Promise<HealthResponse> {
  try {
    const response = await apiClient.get<HealthResponse>('/api/health');
    return response.data;
  } catch (error) {
    throw toError(error, '상태 확인에 실패했습니다.');
  }
}

export async function login(payload: LoginRequest): Promise<LoginResponse> {
  try {
    const identifier = String(payload.identifier ?? payload.login_id ?? '').trim();
    const response = await apiClient.post<LoginResponse>('/api/auth/login', {
      identifier,
      password: String(payload.password || ''),
    });
    setGuardianTokenFromPayload(response.data);
    return response.data;
  } catch (error) {
    clearGuardianToken();
    throw toError(error, '로그인에 실패했습니다.');
  }
}

export async function getMe(): Promise<SessionResponse> {
  try {
    const response = await apiClient.get<SessionResponse>('/api/auth/me', {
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

export async function logout(): Promise<void> {
  try {
    await apiClient.post('/api/auth/logout');
  } catch (error) {
    throw toError(error, '로그아웃에 실패했습니다.');
  } finally {
    clearGuardianToken();
  }
}

export async function signup(payload: SignupRequest): Promise<SignupResponse> {
  try {
    const response = await apiClient.post<SignupResponse>('/api/auth/signup', {
      login_id: String(payload.login_id || '').trim().toLowerCase(),
      email: String(payload.email || '').trim().toLowerCase(),
      password: String(payload.password || ''),
      name: String(payload.name || '').trim(),
      phone: String(payload.phone || '').replace(/[^0-9]/g, ''),
      role: payload.role ?? 'GUARDIAN',
    });
    return response.data;
  } catch (error) {
    throw toError(error, '회원가입에 실패했습니다.');
  }
}

export async function checkSignupLoginId(loginIdRaw: string): Promise<{ available: boolean; message: string }> {
  try {
    const response = await apiClient.get<{ available: boolean; message?: string }>('/api/auth/signup/check-login-id', {
      params: { login_id: String(loginIdRaw || '').trim().toLowerCase() },
    });
    return {
      available: Boolean(response.data?.available),
      message: String(response.data?.message || ''),
    };
  } catch (error) {
    throw toError(error, '아이디 중복 확인에 실패했습니다.');
  }
}

export async function findId(payload: FindIdRequest): Promise<FindIdResponse> {
  try {
    const response = await apiClient.post<FindIdResponse>('/api/auth/find-id', payload);
    return response.data;
  } catch (error) {
    throw toError(error, '아이디 찾기에 실패했습니다.');
  }
}

export async function findPassword(payload: FindPasswordRequest): Promise<FindPasswordResponse> {
  try {
    const response = await apiClient.post<FindPasswordResponse>('/api/auth/find-password', payload);
    return response.data;
  } catch (error) {
    throw toError(error, '비밀번호 찾기에 실패했습니다.');
  }
}

export async function getSubjects(): Promise<{ items: SubjectModel[] }> {
  const fallback = await withApiFallback(
    apiClient.get<{ items?: any[]; subjects?: any[]; data?: any[] }>('/api/subjects'),
    { items: [] }
  );

  const rawItems = fallback.items || fallback.subjects || fallback.data || [];
  return {
    items: rawItems.map(mapSubject).filter((item) => item.subject_id),
  };
}

export async function createSubject(payload: {
  name: string;
  age?: number | null;
  gender?: 'M' | 'F' | 'U';
  phone?: string | null;
}): Promise<SubjectModel> {
  try {
    const response = await apiClient.post<{ subject?: any; item?: any; data?: any }>('/api/subjects', {
      name: payload.name,
      age: payload.age ?? null,
      gender: payload.gender ?? 'U',
      phone: payload.phone ?? null,
    });
    return mapSubject(response.data.subject ?? response.data.item ?? response.data.data ?? {});
  } catch (error) {
    throw toError(error, '대상자 등록에 실패했습니다.');
  }
}

export async function getEvents(subjectId: string, limit = 50): Promise<GuardianEventItem[]> {
  const response = await withApiFallback(
    apiClient.get<{ items?: any[]; data?: any[] }>('/api/events', {
      params: { subject_id: subjectId, limit },
    }),
    { items: [] }
  );
  const rawItems = response.items || response.data || [];
  return dedupeEvents(rawItems.map(mapEvent)).slice(0, limit);
}

export async function getNotifications(subjectId: string, limit = 50): Promise<GuardianEventItem[]> {
  const response = await withApiFallback(
    apiClient.get<{ items?: any[]; data?: any[] }>('/api/notifications', {
      params: { subject_id: subjectId, limit },
    }),
    { items: [] }
  );
  const rawItems = response.items || response.data || [];
  const mappedItems = dedupeEvents(rawItems.map(mapNotification)).slice(0, limit);
  if (mappedItems.length > 0) {
    return mappedItems;
  }
  return getEvents(subjectId, limit);
}

export async function getSubjectStatus(subjectId: string): Promise<SubjectStatusResponse> {
  try {
    const response = await apiClient.get<SubjectStatusResponse>(`/api/subjects/${subjectId}/status`);
    return response.data;
  } catch (error) {
    throw toError(error, '현재 상태를 불러오지 못했습니다.');
  }
}

export async function ackEvent(eventId: number | string, ackNote?: string | null): Promise<void> {
  try {
    await apiClient.post(`/api/events/${eventId}/ack`, {
      ack_note: ackNote ?? null,
    });
  } catch (error) {
    throw toError(error, '확인 처리에 실패했습니다.');
  }
}

export async function getNotificationDetail(
  subjectId: string,
  notificationId: string,
  source: GuardianEventItem['source'] = 'notification'
): Promise<GuardianEventItem | null> {
  if (source === 'event' || source === 'socket') {
    const events = await getEvents(subjectId, 200);
    return events.find((item) => item.event_id === String(notificationId) || item.id === String(notificationId)) || null;
  }

  try {
    const response = await apiClient.get<any>(`/api/notifications/${notificationId}`, {
      params: { subject_id: subjectId },
    });
    return mapNotification(response.data);
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 404) {
      const events = await getEvents(subjectId, 200);
      return events.find((item) => item.event_id === String(notificationId) || item.id === String(notificationId)) || null;
    }
    throw toError(error, '알림 상세를 불러오지 못했습니다.');
  }
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  try {
    await apiClient.patch(`/api/notifications/${notificationId}/read`);
    return;
  } catch {
    try {
      await apiClient.post(`/api/notifications/${notificationId}/read`);
      return;
    } catch {
      try {
        await apiClient.patch(`/api/notifications/${notificationId}`, { read: true });
        return;
      } catch (error) {
        throw toError(error, '알림 읽음 처리에 실패했습니다.');
      }
    }
  }
}

export async function createFalseReport(payload: {
  subject_id: string;
  event_id?: string | null;
  notification_id?: string | null;
  reason_code: string;
  comment?: string;
}): Promise<FalseReportItem> {
  try {
    const response = await apiClient.post<FalseReportItem>('/api/false-reports', {
      subject_id: payload.subject_id,
      event_id: payload.event_id || undefined,
      notification_id: payload.notification_id || undefined,
      reason_code: payload.reason_code,
      comment: payload.comment || '',
    });
    return response.data;
  } catch (error) {
    throw toError(error, '오탐 신고에 실패했습니다.');
  }
}

export async function getFalseReports(
  subjectId: string,
  params?: {
    limit?: number;
    notification_id?: string | number | null;
    event_id?: string | number | null;
  }
): Promise<FalseReportItem[]> {
  try {
    const response = await apiClient.get<FalseReportItem[]>('/api/false-reports', {
      params: {
        subject_id: subjectId,
        limit: params?.limit ?? 100,
        notification_id: params?.notification_id || undefined,
        event_id: params?.event_id || undefined,
      },
    });
    return response.data || [];
  } catch (error) {
    throw toError(error, '오탐 신고 내역을 불러오지 못했습니다.');
  }
}

export async function withdrawMe(): Promise<void> {
  try {
    await apiClient.post('/api/auth/withdraw');
  } catch (error) {
    throw toError(error, '회원 탈퇴에 실패했습니다.');
  } finally {
    clearGuardianToken();
  }
}
