const db = require('../db/pool');
const { getIO } = require('../socket');
const { getNotificationConfig } = require('../config/env');
const { sendPush, sendSMS, withRetry } = require('./externalNotificationService');
const { normalizeEventType } = require('../constants/eventTypes');

let notifMetaPromise = null;

function toMysqlDateTime(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

async function resolveNotificationMeta() {
  if (!notifMetaPromise) {
    notifMetaPromise = (async () => {
      const colsResult = await db.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'notification'`
      );
      const cols = new Set(colsResult.rows.map((row) => String(row.column_name)));
      if (!cols.has('notification_id') || !cols.has('subject_id') || !cols.has('title') || !cols.has('severity') || !cols.has('created_at')) {
        throw new Error('notification table schema is invalid');
      }

      return {
        tableName: 'notification',
        idCol: 'notification_id',
        subjectCol: 'subject_id',
        userCol: cols.has('user_id') ? 'user_id' : null,
        typeCol: cols.has('alert_type') ? 'alert_type' : null,
        eventTypeCol: cols.has('event_type') ? 'event_type' : null,
        titleCol: 'title',
        messageCol: cols.has('message') ? 'message' : null,
        severityCol: 'severity',
        riskLevelCol: cols.has('risk_level') ? 'risk_level' : null,
        readCol: cols.has('is_read') ? 'is_read' : null,
        createdCol: 'created_at',
      };
    })().catch((error) => {
      notifMetaPromise = null;
      throw error;
    });
  }
  return notifMetaPromise;
}

function isShouldNotify(severity) {
  const normalized = String(severity || '').toUpperCase();
  return normalized === 'HIGH' || normalized === 'MEDIUM';
}

async function upsertNotificationRow(meta, payload, dedupeWindowMs) {
  const { subjectId, userId, type, title, severity, eventTs } = payload;
  if (!meta.subjectCol || !meta.idCol || !meta.createdCol) {
    throw new Error('notification table metadata is invalid');
  }

  const dedupeIntervalSeconds = Math.max(1, Math.floor(dedupeWindowMs / 1000));
  const dedupeCutoff = new Date(Date.now() - dedupeIntervalSeconds * 1000);
  let existing = null;
  if (meta.typeCol) {
    const existingResult = await db.query(
      `SELECT ${meta.idCol} AS notification_id
       FROM public.${meta.tableName}
       WHERE ${meta.subjectCol} = $1
         AND UPPER(COALESCE(${meta.typeCol}, '')) = $2
         AND ${meta.createdCol} >= $3
       ORDER BY ${meta.createdCol} DESC
       LIMIT 1`,
      [subjectId, String(type || '').toUpperCase(), dedupeCutoff]
    );
    existing = existingResult.rows[0] || null;
  }

  const normalizedTs = toMysqlDateTime(eventTs);

  if (existing) {
    const params = [];
    const updates = [];
    const push = (expr, value) => {
      params.push(value);
      updates.push(`${expr} = $${params.length}`);
    };

    if (meta.typeCol) push(meta.typeCol, type);
    if (meta.userCol && userId) push(meta.userCol, userId);
    if (meta.eventTypeCol && meta.eventTypeCol !== meta.typeCol) push(meta.eventTypeCol, type);
    if (meta.titleCol) push(meta.titleCol, title);
    if (meta.messageCol && meta.messageCol !== meta.titleCol) push(meta.messageCol, title);
    if (meta.severityCol) push(meta.severityCol, severity);
    if (meta.riskLevelCol && meta.riskLevelCol !== meta.severityCol) push(meta.riskLevelCol, severity);
    if (meta.readCol) updates.push(`${meta.readCol} = FALSE`);
    if (meta.createdCol) {
      if (normalizedTs) {
        params.push(normalizedTs);
        updates.push(`${meta.createdCol} = $${params.length}::timestamptz`);
      } else {
        updates.push(`${meta.createdCol} = NOW()`);
      }
    }

    params.push(existing.notification_id);

    const updated = await db.query(
      `UPDATE public.${meta.tableName}
       SET ${updates.join(', ')}
       WHERE ${meta.idCol} = $${params.length}
       RETURNING
         ${meta.idCol} AS notification_id,
         ${meta.subjectCol} AS subject_id,
         ${meta.typeCol ? `${meta.typeCol}` : 'NULL::text'} AS alert_type,
         ${meta.titleCol ? `${meta.titleCol}` : 'NULL::text'} AS title,
         ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS severity,
         ${meta.readCol ? `${meta.readCol}` : 'FALSE'} AS is_read,
         ${meta.createdCol} AS created_at`,
      params
    );
    return { row: updated.rows[0], created: false };
  }

  const cols = [];
  const values = [];
  const params = [];
  const pushCol = (col, exprOrValue, isExpr = false) => {
    cols.push(col);
    if (isExpr) {
      values.push(exprOrValue);
      return;
    }
    params.push(exprOrValue);
    values.push(`$${params.length}`);
  };

  if (meta.subjectCol) pushCol(meta.subjectCol, subjectId);
  if (meta.userCol && userId) pushCol(meta.userCol, userId);
  if (meta.typeCol) pushCol(meta.typeCol, type);
  if (meta.eventTypeCol && meta.eventTypeCol !== meta.typeCol) pushCol(meta.eventTypeCol, type);
  if (meta.titleCol) pushCol(meta.titleCol, title);
  if (meta.messageCol && meta.messageCol !== meta.titleCol) pushCol(meta.messageCol, title);
  if (meta.severityCol) pushCol(meta.severityCol, severity);
  if (meta.riskLevelCol && meta.riskLevelCol !== meta.severityCol) pushCol(meta.riskLevelCol, severity);
  if (meta.readCol) pushCol(meta.readCol, 'FALSE', true);
  if (meta.createdCol) {
    if (normalizedTs) {
      params.push(normalizedTs);
      values.push(`$${params.length}::timestamptz`);
      cols.push(meta.createdCol);
    } else {
      pushCol(meta.createdCol, 'NOW()', true);
    }
  }

  const inserted = await db.query(
    `INSERT INTO public.${meta.tableName} (${cols.join(', ')})
     VALUES (${values.join(', ')})
     RETURNING
       ${meta.idCol} AS notification_id,
       ${meta.subjectCol} AS subject_id,
       ${meta.typeCol ? `${meta.typeCol}` : 'NULL::text'} AS alert_type,
       ${meta.titleCol ? `${meta.titleCol}` : 'NULL::text'} AS title,
       ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS severity,
       ${meta.readCol ? `${meta.readCol}` : 'FALSE'} AS is_read,
       ${meta.createdCol} AS created_at`,
    params
  );

  return { row: inserted.rows[0], created: true };
}

async function resolveNotificationUserId(subjectId, userIdRaw) {
  const normalized = String(userIdRaw || '').trim();
  if (normalized) return normalized;

  const fallback = await db.query(
    `SELECT user_id
     FROM public.user_subject
     WHERE subject_id = $1
     ORDER BY CASE WHEN UPPER(COALESCE(role, '')) = 'MAIN' THEN 0 ELSE 1 END, user_subject_id ASC
     LIMIT 1`,
    [subjectId]
  );

  return fallback.rows[0]?.user_id ? String(fallback.rows[0].user_id) : null;
}

async function notifyExternalChannels(subjectId, message, severity) {
  if (!isShouldNotify(severity)) return;
  const users = await db.query(
    `SELECT u.user_id, u.phone
     FROM public.user_subject us
     JOIN public.users u ON u.user_id = us.user_id
     WHERE us.subject_id = $1`,
    [subjectId]
  );

  await Promise.all(
    users.rows.map(async (user) => {
      const tasks = [withRetry(() => sendPush(user.user_id, message), 1)];
      if (user.phone) {
        tasks.push(withRetry(() => sendSMS(user.phone, message), 1));
      }
      await Promise.all(tasks);
    })
  );
}

async function emitNotificationSocket(payload) {
  let io = null;
  try {
    io = getIO();
  } catch (_socketError) {
    return;
  }
  const watchers = await db.query(
    `SELECT user_id
     FROM public.user_subject
     WHERE subject_id = $1`,
    [payload.subjectId]
  );

  if (isShouldNotify(payload.severity)) {
    for (const rowUser of watchers.rows) {
      io.to(`user:${rowUser.user_id}`).emit('alert', payload);
    }
  }

  io.emit('admin:alert_update', {
    alertId: payload.id,
    subjectId: payload.subjectId,
    eventType: payload.type,
    severity: payload.severity,
    title: payload.title,
    occurredAt: payload.createdAt,
  });
  io.emit('admin:triage_update', {
    reason: 'alert',
    ts: new Date().toISOString(),
    subjectId: payload.subjectId,
  });
}

async function createOrUpdateNotification({
  subjectId,
  userId = null,
  type,
  title,
  severity,
  eventTs = null,
  dedupeWindowMs = null,
}) {
  const normalizedSubjectId = String(subjectId || '').trim();
  const normalizedType = normalizeEventType(type);
  const normalizedTitle = String(title || '').trim();
  const normalizedSeverity = String(severity || '').trim().toUpperCase();
  if (!normalizedSubjectId || !normalizedType || !normalizedTitle || !['HIGH', 'MEDIUM', 'LOW'].includes(normalizedSeverity)) {
    throw new Error('invalid notification payload');
  }

  const meta = await resolveNotificationMeta();
  const cfg = getNotificationConfig();
  const windowMs = Number.isFinite(Number(dedupeWindowMs)) ? Number(dedupeWindowMs) : cfg.dedupeWindowMs;
  const resolvedUserId = meta.userCol ? await resolveNotificationUserId(normalizedSubjectId, userId) : null;

  const upserted = await upsertNotificationRow(
    meta,
    {
      subjectId: normalizedSubjectId,
      userId: resolvedUserId,
      type: normalizedType,
      title: normalizedTitle,
      severity: normalizedSeverity,
      eventTs,
    },
    windowMs
  );

  const row = upserted.row;
  const payload = {
    id: String(row.notification_id || ''),
    subjectId: String(row.subject_id || normalizedSubjectId),
    type: String(row.alert_type || normalizedType),
    title: String(row.title || normalizedTitle),
    severity: String(row.severity || normalizedSeverity),
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };

  await emitNotificationSocket(payload);

  try {
    await notifyExternalChannels(payload.subjectId, payload.title, payload.severity);
  } catch (error) {
    console.error('[notification] external delivery failed', error.message);
  }

  return { ...payload, created: upserted.created };
}

module.exports = {
  resolveNotificationMeta,
  createOrUpdateNotification,
};
