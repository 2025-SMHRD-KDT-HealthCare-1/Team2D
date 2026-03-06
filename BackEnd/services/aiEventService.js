const db = require('../db/pool');
const { getIO } = require('../socket');
const { createOrUpdateNotification } = require('./notificationService');
const { EVENT_TYPE_LABELS, normalizeEventType } = require('../constants/eventTypes');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

const KST_TIMEZONE = 'Asia/Seoul';
const MYSQL_DATETIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';

let tableExistsCache = null;
let columnCache = null;

function createValidationError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = 'VALIDATION_ERROR';
  return error;
}

function formatKstDateTime(value, fieldName = 'datetime') {
  const parsed = dayjs(value);
  if (!parsed.isValid()) {
    throw createValidationError(`${fieldName} must be a valid datetime.`);
  }
  return parsed.tz(KST_TIMEZONE).format(MYSQL_DATETIME_FORMAT);
}

function getCurrentKstDateTime() {
  return dayjs().tz(KST_TIMEZONE).format(MYSQL_DATETIME_FORMAT);
}

function normalizeOccurredAt(value) {
  const parsed = dayjs(value);
  if (!parsed.isValid()) {
    throw createValidationError('occurred_at must be a valid datetime.');
  }
  return parsed.toISOString();
}

function normalizeConfidence(value) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw createValidationError('confidence must be numeric when provided.');
  }
  return parsed;
}

function normalizeRiskLevel(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (['DANGER', 'CRITICAL', 'HIGH'].includes(normalized)) return 'HIGH';
  if (['WARNING', 'MEDIUM'].includes(normalized)) return 'MEDIUM';
  return 'LOW';
}

function getDefaultRiskLevel(eventType) {
  const normalized = String(eventType || '').trim().toUpperCase();
  if (normalized === 'FALL') return 'HIGH';
  if (normalized === 'WANDER') return 'MEDIUM';
  if (normalized === 'INACTIVE') return 'MEDIUM';
  return 'LOW';
}

function normalizeAiEventPayload(body) {
  const payload = body && typeof body === 'object' ? body : {};
  const deviceId = String(payload.device_id ?? payload.deviceId ?? '').trim();
  const subjectId = String(payload.subject_id ?? payload.subjectId ?? '').trim();
  const rawEventType = String(payload.event_type ?? payload.eventType ?? '').trim();

  if (!deviceId) throw createValidationError('device_id is required.');
  if (!subjectId) throw createValidationError('subject_id is required.');
  if (!rawEventType) throw createValidationError('event_type is required.');

  return {
    deviceId,
    subjectId,
    rawEventType,
    normalizedEventType: normalizeEventType(rawEventType),
    riskLevel:
      payload.risk_level !== undefined || payload.riskLevel !== undefined
        ? normalizeRiskLevel(payload.risk_level ?? payload.riskLevel)
        : getDefaultRiskLevel(normalizeEventType(rawEventType) || rawEventType),
    confidence: normalizeConfidence(payload.confidence),
    occurredAt: normalizeOccurredAt(payload.occurred_at ?? payload.occurredAt),
    meta: payload.meta && typeof payload.meta === 'object' ? { ...payload.meta } : {},
    rawPayload: payload,
  };
}

async function tableExists(name) {
  if (!tableExistsCache) tableExistsCache = {};
  if (tableExistsCache[name] !== undefined) return tableExistsCache[name];
  const result = await db.query(
    `SELECT 1
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1
     LIMIT 1`,
    [name]
  );
  tableExistsCache[name] = result.rowCount > 0;
  return tableExistsCache[name];
}

async function getColumns(tableName) {
  if (!columnCache) columnCache = {};
  if (columnCache[tableName]) return columnCache[tableName];
  const result = await db.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  const set = new Set(result.rows.map((row) => String(row.column_name)));
  columnCache[tableName] = set;
  return set;
}

async function insertIntoEventLog(event) {
  if (!event.normalizedEventType) {
    return null;
  }

  if (!(await tableExists('event_log'))) {
    return null;
  }

  const cols = await getColumns('event_log');
  const idCol = cols.has('event_id') ? 'event_id' : cols.has('id') ? 'id' : null;
  const occurredCol = cols.has('occurred_at') ? 'occurred_at' : cols.has('created_at') ? 'created_at' : null;
  const metaCol = cols.has('meta') ? 'meta' : cols.has('payload') ? 'payload' : null;
  const occurredAtKst = formatKstDateTime(event.occurredAt, 'occurred_at');
  const createdAtKst = getCurrentKstDateTime();

  if (!idCol || !occurredCol || !cols.has('subject_id') || !cols.has('event_type')) {
    return null;
  }

  const insertCols = ['subject_id', 'event_type'];
  const values = ['$1', '$2'];
  const params = [event.subjectId, event.normalizedEventType];

  if (cols.has('risk_level')) {
    insertCols.push('risk_level');
    params.push(event.riskLevel);
    values.push(`$${params.length}`);
  }
  if (cols.has('severity')) {
    insertCols.push('severity');
    params.push(event.riskLevel);
    values.push(`$${params.length}`);
  }
  if (cols.has('confidence')) {
    insertCols.push('confidence');
    params.push(event.confidence);
    values.push(`$${params.length}`);
  }

  insertCols.push(occurredCol);
  params.push(occurredAtKst);
  values.push(`$${params.length}`);

  if (cols.has('created_at')) {
    insertCols.push('created_at');
    params.push(createdAtKst);
    values.push(`$${params.length}`);
  }

  if (metaCol) {
    insertCols.push(metaCol);
    params.push(
      JSON.stringify({
        device_id: event.deviceId,
        original_event_type: event.rawEventType,
        ...event.meta,
      })
    );
    values.push(`$${params.length}::jsonb`);
  }

  const result = await db.query(
    `INSERT INTO public.event_log (${insertCols.join(', ')})
     VALUES (${values.join(', ')})
     RETURNING
       ${idCol} AS id,
       subject_id,
       event_type,
       ${cols.has('risk_level') ? 'risk_level' : cols.has('severity') ? 'severity' : `'LOW'::text`} AS risk_level,
       ${cols.has('confidence') ? 'confidence' : 'NULL::numeric'} AS confidence,
       ${occurredCol} AS occurred_at`,
    params
  );

  return {
    id: Number(result.rows[0]?.id || 0),
    sourceTable: 'event_log',
  };
}

async function insertIntoAnalysisResult(event) {
  if (!(await tableExists('analysis_result'))) {
    return null;
  }

  const cols = await getColumns('analysis_result');
  const occurredAtKst = formatKstDateTime(event.occurredAt, 'occurred_at');
  const createdAtKst = getCurrentKstDateTime();
  if (!cols.has('subject_id')) {
    return null;
  }

  const insertCols = ['subject_id'];
  const values = ['$1'];
  const params = [event.subjectId];

  if (cols.has('event_type')) {
    insertCols.push('event_type');
    params.push(event.rawEventType);
    values.push(`$${params.length}`);
  }
  if (cols.has('risk_level')) {
    insertCols.push('risk_level');
    params.push(event.riskLevel);
    values.push(`$${params.length}`);
  }
  if (cols.has('severity')) {
    insertCols.push('severity');
    params.push(event.riskLevel);
    values.push(`$${params.length}`);
  }
  if (cols.has('confidence')) {
    insertCols.push('confidence');
    params.push(event.confidence);
    values.push(`$${params.length}`);
  }
  if (cols.has('analyzed_at')) {
    insertCols.push('analyzed_at');
    params.push(occurredAtKst);
    values.push(`$${params.length}`);
  }
  if (cols.has('created_at')) {
    insertCols.push('created_at');
    params.push(createdAtKst);
    values.push(`$${params.length}`);
  }

  const result = await db.query(
    `INSERT INTO public.analysis_result (${insertCols.join(', ')})
     VALUES (${values.join(', ')})
     RETURNING
       analysis_id AS id`,
    params
  );

  return {
    id: Number(result.rows[0]?.id || 0),
    sourceTable: 'analysis_result',
  };
}

async function insertAiEvent(rawBody) {
  const event = normalizeAiEventPayload(rawBody);

  console.log('[ai-event] received payload', {
    device_id: event.deviceId,
    subject_id: event.subjectId,
    event_type: event.rawEventType,
    occurred_at: event.occurredAt,
  });

  const saved = (await insertIntoEventLog(event)) || (await insertIntoAnalysisResult(event));
  if (!saved) {
    console.warn('[ai-event] no compatible table found; payload only logged');
    return {
      id: null,
      sourceTable: null,
      event,
      notificationId: null,
    };
  }

  let notification = null;
  if (event.normalizedEventType) {
    notification = await createOrUpdateNotification({
      subjectId: event.subjectId,
      type: event.normalizedEventType,
      title: `${EVENT_TYPE_LABELS[event.normalizedEventType] || event.normalizedEventType}이 감지되었습니다.`,
      severity: event.riskLevel,
      eventTs: event.occurredAt,
    });
  }

  return {
    id: saved.id,
    sourceTable: saved.sourceTable,
    event,
    notificationId: notification?.id ? String(notification.id) : null,
  };
}

function buildSocketPayload(result) {
  return {
    id: result.id,
    device_id: result.event.deviceId,
    deviceId: result.event.deviceId,
    subject_id: result.event.subjectId,
    subjectId: result.event.subjectId,
    event_type: result.event.rawEventType,
    eventType: result.event.rawEventType,
    normalized_event_type: result.event.normalizedEventType,
    risk_level: result.event.riskLevel,
    riskLevel: result.event.riskLevel,
    confidence: result.event.confidence,
    occurred_at: result.event.occurredAt,
    occurredAt: result.event.occurredAt,
    meta: result.event.meta,
    source_table: result.sourceTable,
    notification_id: result.notificationId,
  };
}

function emitAiEvent(payload) {
  let io;
  try {
    io = getIO();
  } catch (_error) {
    return;
  }

  io.to(`subject:${payload.subject_id}`).emit('ai_event', payload);
}

module.exports = {
  insertAiEvent,
  buildSocketPayload,
  emitAiEvent,
};
