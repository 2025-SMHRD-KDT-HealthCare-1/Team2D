const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

const db = require('../db/pool');
const { createError } = require('./accessService');
const { getIO } = require('../socket');

dayjs.extend(utc);
dayjs.extend(timezone);

const KST_TIMEZONE = 'Asia/Seoul';
const MYSQL_DATETIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';
const SUPPORTED_EVENT_TYPES = new Set(['FALL', 'INACTIVE', 'WANDER']);
let eventLogColumnsPromise = null;
const EVENT_STATUS_META = {
  FALL: { status: 'DANGER', priority: 3, ttlSeconds: 600, defaultMessage: '낙상 이벤트가 감지되었습니다.' },
  INACTIVE: { status: 'WARN', priority: 2, ttlSeconds: 300, defaultMessage: '무활동 이벤트가 감지되었습니다.' },
  WANDER: { status: 'WARN', priority: 1, ttlSeconds: 180, defaultMessage: '배회 이벤트가 감지되었습니다.' },
};

function getCurrentKstDateTime() {
  return dayjs().tz(KST_TIMEZONE).format(MYSQL_DATETIME_FORMAT);
}

function normalizeActorRole(actor) {
  const role = String(actor?.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return 'ADMIN';
  return 'GUARDIAN';
}

function resolveAckColumns(columns, actor = null) {
  const role = normalizeActorRole(actor);
  if (
    role === 'ADMIN' &&
    columns.has('admin_ack_at') &&
    columns.has('admin_ack_by') &&
    columns.has('admin_ack_note')
  ) {
    return { ackAt: 'admin_ack_at', ackBy: 'admin_ack_by', ackNote: 'admin_ack_note' };
  }
  if (
    role === 'GUARDIAN' &&
    columns.has('guardian_ack_at') &&
    columns.has('guardian_ack_by') &&
    columns.has('guardian_ack_note')
  ) {
    return { ackAt: 'guardian_ack_at', ackBy: 'guardian_ack_by', ackNote: 'guardian_ack_note' };
  }
  if (columns.has('ack_at') && columns.has('ack_by') && columns.has('ack_note')) {
    return { ackAt: 'ack_at', ackBy: 'ack_by', ackNote: 'ack_note' };
  }
  return { ackAt: null, ackBy: null, ackNote: null };
}

async function getEventLogColumns() {
  if (!eventLogColumnsPromise) {
    eventLogColumnsPromise = db
      .query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'event_log'`
      )
      .then((result) => new Set(result.rows.map((row) => String(row.column_name))))
      .catch((error) => {
        eventLogColumnsPromise = null;
        throw error;
      });
  }
  return eventLogColumnsPromise;
}

function normalizeEventType(value) {
  const normalized = String(value || '').trim().toUpperCase();
  return SUPPORTED_EVENT_TYPES.has(normalized) ? normalized : '';
}

function parseMeta(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch (_error) {
    return {};
  }
}

function toResponseEvent(row) {
  if (!row) return null;
  const meta = parseMeta(row.meta);
  const eventType = normalizeEventType(row.event_type);
  const message =
    String(meta.message || meta.title || row.message || '').trim() ||
    EVENT_STATUS_META[eventType]?.defaultMessage ||
    '이벤트가 감지되었습니다.';

  return {
    event_id: Number(row.event_id),
    event_type: eventType || String(row.event_type || '').trim().toUpperCase() || null,
    risk_level: row.risk_level ?? null,
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    occurred_at: row.occurred_at ? String(row.occurred_at) : null,
    message,
    ack_at: row.ack_at ? String(row.ack_at) : null,
  };
}

function isActiveEvent(row, nowKst) {
  const eventType = normalizeEventType(row.event_type);
  if (!eventType) return false;
  if (row.ack_at) return false;

  const rule = EVENT_STATUS_META[eventType];
  if (!rule) return false;

  const occurredAt = dayjs(row.occurred_at).tz(KST_TIMEZONE);
  if (!occurredAt.isValid()) return false;

  const diffSeconds = nowKst.diff(occurredAt, 'second');
  return diffSeconds >= 0 && diffSeconds <= rule.ttlSeconds;
}

function pickActiveEvent(rows, nowKst) {
  const activeRows = rows.filter((row) => isActiveEvent(row, nowKst));
  if (activeRows.length === 0) return null;

  activeRows.sort((a, b) => {
    const aRule = EVENT_STATUS_META[normalizeEventType(a.event_type)] || { priority: 0 };
    const bRule = EVENT_STATUS_META[normalizeEventType(b.event_type)] || { priority: 0 };
    if (bRule.priority !== aRule.priority) return bRule.priority - aRule.priority;
    return String(b.occurred_at || '').localeCompare(String(a.occurred_at || ''));
  });

  return activeRows[0];
}

async function getSubjectEventRows(subjectId, limit = 50, actor = null) {
  const columns = await getEventLogColumns();
  const ackColumns = resolveAckColumns(columns, actor);
  const ackAtExpr = ackColumns.ackAt ? `${ackColumns.ackAt} AS ack_at` : 'NULL AS ack_at';
  const ackByExpr = ackColumns.ackBy ? `${ackColumns.ackBy} AS ack_by` : 'NULL AS ack_by';
  const ackNoteExpr = ackColumns.ackNote ? `${ackColumns.ackNote} AS ack_note` : 'NULL AS ack_note';
  const metaExpr = columns.has('meta') ? 'meta' : 'NULL AS meta';

  const result = await db.query(
    `SELECT
       event_id,
       subject_id,
       event_type,
       risk_level,
       confidence,
       occurred_at,
       ${ackAtExpr},
       ${ackByExpr},
       ${ackNoteExpr},
       ${metaExpr}
     FROM event_log
     WHERE subject_id = $1
       AND event_type IN ('FALL', 'INACTIVE', 'WANDER')
     ORDER BY occurred_at DESC
     LIMIT $2`,
    [subjectId, limit]
  );
  return result.rows;
}

async function getSubjectStatus(subjectId, actor = null) {
  const normalizedSubjectId = Number(subjectId);
  if (!Number.isInteger(normalizedSubjectId) || normalizedSubjectId <= 0) {
    throw createError(400, 'subjectId must be a positive integer.', 'VALIDATION_ERROR');
  }

  const rows = await getSubjectEventRows(normalizedSubjectId, 100, actor);
  const latestRow = rows[0] || null;
  const nowKst = dayjs().tz(KST_TIMEZONE);
  const activeRow = pickActiveEvent(rows, nowKst);
  const activeType = normalizeEventType(activeRow?.event_type);

  return {
    subject_id: normalizedSubjectId,
    status: activeRow ? EVENT_STATUS_META[activeType].status : 'NORMAL',
    last_detected_at: latestRow?.occurred_at ? String(latestRow.occurred_at) : null,
    recent_event_type: latestRow ? normalizeEventType(latestRow.event_type) || null : null,
    active_event: toResponseEvent(activeRow),
  };
}

async function ackEvent(eventId, payload = {}, actor = null) {
  const normalizedEventId = Number(eventId);
  if (!Number.isInteger(normalizedEventId) || normalizedEventId <= 0) {
    throw createError(400, 'eventId must be a positive integer.', 'VALIDATION_ERROR');
  }

  const columns = await getEventLogColumns();
  const ackColumns = resolveAckColumns(columns, actor);
  if (!ackColumns.ackAt || !ackColumns.ackBy || !ackColumns.ackNote) {
    throw createError(500, 'event_log ack columns are missing.', 'EVENT_ACK_SCHEMA_INVALID');
  }

  const current = await db.query(
    `SELECT event_id, subject_id, ${ackColumns.ackAt} AS ack_at
     FROM event_log
     WHERE event_id = $1
       AND event_type IN ('FALL', 'INACTIVE', 'WANDER')
     LIMIT 1`,
    [normalizedEventId]
  );

  if (current.rowCount === 0) {
    throw createError(404, 'Event not found.', 'EVENT_NOT_FOUND');
  }

  if (current.rows[0].ack_at) {
    throw createError(409, 'Event already acknowledged.', 'EVENT_ALREADY_ACKED');
  }

  const ackAt = getCurrentKstDateTime();
  const ackByRaw = payload.ack_by ?? payload.ackBy ?? actor?.user_id ?? null;
  const ackBy = ackByRaw === null || ackByRaw === undefined || ackByRaw === '' ? null : Number(ackByRaw);
  const ackNoteRaw = payload.ack_note ?? payload.ackNote ?? null;
  const ackNote = ackNoteRaw === null || ackNoteRaw === undefined ? null : String(ackNoteRaw).trim().slice(0, 255) || null;

  await db.query(
    `UPDATE event_log
     SET ${ackColumns.ackAt} = $2,
         ${ackColumns.ackBy} = $3,
         ${ackColumns.ackNote} = $4
     WHERE event_id = $1
       AND ${ackColumns.ackAt} IS NULL`,
    [normalizedEventId, ackAt, Number.isFinite(ackBy) ? ackBy : null, ackNote]
  );

  const subjectStatus = await getSubjectStatus(current.rows[0].subject_id, actor);
  emitSubjectStatusToUser(actor?.user_id, subjectStatus.subject_id, subjectStatus);

  return { ok: true };
}

async function getEventForAck(eventId, actor = null) {
  const normalizedEventId = Number(eventId);
  if (!Number.isInteger(normalizedEventId) || normalizedEventId <= 0) {
    throw createError(400, 'eventId must be a positive integer.', 'VALIDATION_ERROR');
  }

  const columns = await getEventLogColumns();
  const ackColumns = resolveAckColumns(columns, actor);
  if (!ackColumns.ackAt) {
    throw createError(500, 'event_log ack columns are missing.', 'EVENT_ACK_SCHEMA_INVALID');
  }

  const result = await db.query(
    `SELECT event_id, subject_id, event_type, ${ackColumns.ackAt} AS ack_at
     FROM event_log
     WHERE event_id = $1
       AND event_type IN ('FALL', 'INACTIVE', 'WANDER')
     LIMIT 1`,
    [normalizedEventId]
  );

  return result.rows[0] || null;
}

function emitSubjectStatus(subjectId, payload) {
  try {
    const io = getIO();
    io.to(`subject:${subjectId}`).emit('subject_status', payload);
  } catch (_error) {
    // Ignore socket initialization errors.
  }
}

function emitSubjectStatusToUser(userId, subjectId, payload = null) {
  const normalizedUserId = Number(userId);
  if (!Number.isInteger(normalizedUserId) || normalizedUserId <= 0) return;
  try {
    const io = getIO();
    io.to(`user:${normalizedUserId}`).emit('subject_status', payload || { subject_id: Number(subjectId) });
  } catch (_error) {
    // Ignore socket initialization errors.
  }
}

module.exports = {
  getCurrentKstDateTime,
  getSubjectStatus,
  ackEvent,
  getEventForAck,
  emitSubjectStatus,
  emitSubjectStatusToUser,
};
