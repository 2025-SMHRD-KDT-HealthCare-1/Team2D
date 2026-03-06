const { getNotificationConfig } = require('../config/env');

async function postJson(url, payload, apiKey, kind) {
  if (!url) {
    return { ok: true, skipped: true };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`${kind} provider failed: ${response.status} ${text}`.trim());
  }

  return { ok: true };
}

async function sendPush(userId, message) {
  const cfg = getNotificationConfig();
  if (!cfg.pushApiKey) {
    return { ok: true, skipped: true };
  }

  return postJson(
    cfg.pushApiUrl,
    {
      userId: String(userId),
      message: String(message || ''),
      timestamp: new Date().toISOString(),
    },
    cfg.pushApiKey,
    'push'
  );
}

async function sendSMS(phone, message) {
  const cfg = getNotificationConfig();
  if (!cfg.smsApiKey) {
    return { ok: true, skipped: true };
  }

  return postJson(
    cfg.smsApiUrl,
    {
      phone: String(phone || ''),
      message: String(message || ''),
      timestamp: new Date().toISOString(),
    },
    cfg.smsApiKey,
    'sms'
  );
}

async function withRetry(task, retries = 1) {
  try {
    return await task();
  } catch (error) {
    if (retries <= 0) throw error;
    return task();
  }
}

module.exports = {
  sendPush,
  sendSMS,
  withRetry,
};
