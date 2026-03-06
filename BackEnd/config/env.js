function getPort() {
  return Number(process.env.PORT) || 3000;
}

function getDbConfig() {
  const password = String(process.env.DB_PASSWORD ?? '').trim();
  if (!password) {
    throw new Error('Database password is missing. Set DB_PASSWORD in BackEnd/.env.');
  }

  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'mysql',
    user: process.env.DB_USER || 'root',
    password,
  };
}

function getCorsOrigins() {
  const raw = process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || '';
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function getSessionConfig() {
  return {
    secret: process.env.SESSION_SECRET || 'team5d-dev-session-secret',
    cookieName: process.env.SESSION_COOKIE_NAME || 'team5d.sid',
    maxAgeMs: Number(process.env.SESSION_MAX_AGE_MS || 7 * 24 * 60 * 60 * 1000),
    secure: process.env.NODE_ENV === 'production',
  };
}

function getCameraMode() {
  const configured = String(process.env.CAMERA_MODE || '').trim().toUpperCase();
  if (configured) {
    return configured;
  }
  return process.env.RTSP_URL ? 'RTSP' : 'WEBCAM';
}

function getRealtimeEventConfig() {
  return {
    confirmConsecutiveCount: Number(process.env.EVENT_CONFIRM_CONSECUTIVE_COUNT || 3),
    confirmDurationMs: Number(process.env.EVENT_CONFIRM_DURATION_MS || 3000),
    cooldownMs: Number(process.env.EVENT_COOLDOWN_MS || 30000),
    sequenceGapMs: Number(process.env.EVENT_SEQUENCE_GAP_MS || 2000),
  };
}

function getNotificationConfig() {
  return {
    dedupeWindowMs: Number(process.env.ALERT_DEDUPE_WINDOW_MS || 120000),
    pushApiKey: process.env.PUSH_API_KEY || '',
    smsApiKey: process.env.SMS_API_KEY || '',
    pushApiUrl: process.env.PUSH_API_URL || '',
    smsApiUrl: process.env.SMS_API_URL || '',
  };
}

module.exports = {
  getPort,
  getDbConfig,
  getCorsOrigins,
  getSessionConfig,
  getCameraMode,
  getRealtimeEventConfig,
  getNotificationConfig,
};
