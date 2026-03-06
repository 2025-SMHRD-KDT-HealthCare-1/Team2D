export interface HealthResponse {
  ok: boolean;
  ts: string;
  database: boolean;
}

export interface LoginRequest {
  identifier?: string;
  login_id?: string;
  password: string;
}

export interface LoginResponse {
  user: {
    user_id: string;
    login_id: string;
    name: string;
    email: string;
    phone: string | null;
    role: 'GUARDIAN' | 'ADMIN';
    status: 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN';
    created_at: string;
    last_login_at: string | null;
  };
}

export interface SessionResponse {
  authenticated: boolean;
  user: LoginResponse['user'] | null;
}

export interface SignupRequest {
  login_id: string;
  name: string;
  password: string;
  email: string;
  phone: string;
  role: 'GUARDIAN' | 'ADMIN';
}

export interface SignupResponse {
  user_id: string;
  login_id: string;
  email: string;
  name: string;
  phone: string;
  role: 'GUARDIAN' | 'ADMIN';
  status: 'ACTIVE' | 'SUSPENDED' | 'WITHDRAWN';
}

export interface FindIdRequest {
  name: string;
  email: string;
}

export interface FindIdResponse {
  userId: string;
}

export interface FindPasswordRequest {
  userId: string;
  name: string;
  email: string;
}

export interface FindPasswordResponse {
  temporaryPasswordIssued: boolean;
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
