const db = require('../db/pool');
const { createOrUpdateNotification } = require('./notificationService');
const { EVENT_TYPE_LABELS, normalizeEventType } = require('../constants/eventTypes');

let tableExistsCache = null;
let columnCache = null;

function toMysqlDateTime(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function normalizeRiskLevel(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (['DANGER', 'CRITICAL', 'HIGH'].includes(normalized)) return 'HIGH';
  if (['WARNING', 'MEDIUM'].includes(normalized)) return 'MEDIUM';
  return 'LOW';
}

function normalizeOccurredAt(value) {
  const raw = value ? new Date(value) : new Date();
  if (Number.isNaN(raw.getTime())) return new Date().toISOString();
  return raw.toISOString();
}

function normalizeConfidence(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

function normalizeEventPayload(body) {
  const payload = body && typeof body === 'object' ? body : {};
  const subjectId = String(payload.subject_id ?? payload.subjectId ?? '').trim();
  const eventType = normalizeEventType(payload.event_type ?? payload.eventType);
  const riskLevel = normalizeRiskLevel(payload.risk_level ?? payload.riskLevel);

  if (!subjectId) {
    const error = new Error('subject_id is required.');
    error.statusCode = 400;
    error.code = 'VALIDATION_ERROR';
    throw error;
  }

  if (!eventType) {
    const error = new Error('event_type must be one of FALL, WANDER, INACTIVE.');
    error.statusCode = 400;
    error.code = 'VALIDATION_ERROR';
    throw error;
  }

  return {
    subjectId,
    eventType,
    riskLevel,
    confidence: normalizeConfidence(payload.confidence),
    occurredAt: normalizeOccurredAt(payload.occurred_at ?? payload.occurredAt),
    meta: payload.meta && typeof payload.meta === 'object' ? payload.meta : {},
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
  if (!(await tableExists('event_log'))) return null;

  const cols = await getColumns('event_log');
  const idCol = cols.has('event_id') ? 'event_id' : cols.has('id') ? 'id' : null;
  const occurredCol = cols.has('occurred_at') ? 'occurred_at' : cols.has('created_at') ? 'created_at' : null;
  const metaCol = cols.has('meta') ? 'meta' : cols.has('payload') ? 'payload' : null;
  if (!idCol || !cols.has('subject_id') || !cols.has('event_type') || !occurredCol) {
    return null;
  }

  const insertCols = ['subject_id', 'event_type'];
  const values = ['$1', '$2'];
  const params = [event.subjectId, event.eventType];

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
  params.push(toMysqlDateTime(event.occurredAt));
  values.push(`$${params.length}::timestamptz`);

  if (metaCol) {
    insertCols.push(metaCol);
    params.push(JSON.stringify(event.meta || {}));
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
    subjectId: String(result.rows[0]?.subject_id || event.subjectId),
    eventType: String(result.rows[0]?.event_type || event.eventType),
    riskLevel: normalizeRiskLevel(result.rows[0]?.risk_level || event.riskLevel),
    confidence: result.rows[0]?.confidence === null || result.rows[0]?.confidence === undefined ? event.confidence : Number(result.rows[0].confidence),
    occurredAt: normalizeOccurredAt(result.rows[0]?.occurred_at || event.occurredAt),
    meta: event.meta || {},
  };
}

async function insertIntoAnalysisResult(event) {
  if (!(await tableExists('analysis_result'))) return null;

  const cols = await getColumns('analysis_result');
  const insertCols = ['subject_id'];
  const values = ['$1'];
  const params = [event.subjectId];

  if (cols.has('event_type')) {
    insertCols.push('event_type');
    params.push(event.eventType);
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
    params.push(toMysqlDateTime(event.occurredAt));
    values.push(`$${params.length}::timestamptz`);
  }
  if (cols.has('created_at')) {
    insertCols.push('created_at');
    params.push(toMysqlDateTime(event.occurredAt));
    values.push(`$${params.length}::timestamptz`);
  }

  const result = await db.query(
    `INSERT INTO public.analysis_result (${insertCols.join(', ')})
     VALUES (${values.join(', ')})
     RETURNING
       analysis_id AS id,
       subject_id,
       COALESCE(event_type, 'UNKNOWN') AS event_type,
       COALESCE(risk_level, severity, 'LOW') AS risk_level,
       confidence,
       COALESCE(analyzed_at, created_at, NOW()) AS occurred_at`,
    params
  );

  return {
    id: Number(result.rows[0]?.id || 0),
    sourceTable: 'analysis_result',
    subjectId: String(result.rows[0]?.subject_id || event.subjectId),
    eventType: String(result.rows[0]?.event_type || event.eventType),
    riskLevel: normalizeRiskLevel(result.rows[0]?.risk_level || event.riskLevel),
    confidence: result.rows[0]?.confidence === null || result.rows[0]?.confidence === undefined ? event.confidence : Number(result.rows[0].confidence),
    occurredAt: normalizeOccurredAt(result.rows[0]?.occurred_at || event.occurredAt),
    meta: event.meta || {},
  };
}

async function saveEvent(rawBody) {
  const event = normalizeEventPayload(rawBody);

  const saved = (await insertIntoEventLog(event)) || (await insertIntoAnalysisResult(event));
  if (!saved) {
    const error = new Error('No supported event storage table found.');
    error.statusCode = 500;
    error.code = 'EVENT_STORAGE_UNAVAILABLE';
    throw error;
  }

  const notification = await createOrUpdateNotification({
    subjectId: saved.subjectId,
    type: saved.eventType,
    title: `${EVENT_TYPE_LABELS[saved.eventType]} 감지`,
    severity: saved.riskLevel,
    eventTs: saved.occurredAt,
  });

  return {
    id: saved.id,
    subject_id: saved.subjectId,
    subjectId: saved.subjectId,
    event_type: saved.eventType,
    eventType: saved.eventType,
    risk_level: saved.riskLevel,
    riskLevel: saved.riskLevel,
    confidence: saved.confidence,
    occurred_at: saved.occurredAt,
    occurredAt: saved.occurredAt,
    meta: saved.meta || {},
    notification_id: notification?.id ? String(notification.id) : null,
    source_table: saved.sourceTable,
  };
}

async function listEvents({ subjectId = null, limit = 20, userId = null } = {}) {
  const normalizedLimit = Math.max(1, Math.min(200, Number(limit || 20)));
  const normalizedSubjectId = subjectId ? String(subjectId).trim() : '';
  const normalizedUserId = userId ? String(userId).trim() : '';
  const subjectAccessJoin = normalizedUserId ? 'JOIN public.user_subject us ON us.subject_id = event_log.subject_id' : '';
  const analysisAccessJoin = normalizedUserId ? 'JOIN public.user_subject us ON us.subject_id = analysis_result.subject_id' : '';
  const whereParts = [];
  const analysisWhereParts = [];
  const params = [];
  const analysisParams = [];

  if (normalizedUserId) {
    params.push(normalizedUserId);
    whereParts.push(`us.user_id::text = $${params.length}::text`);
    analysisParams.push(normalizedUserId);
    analysisWhereParts.push(`us.user_id::text = $${analysisParams.length}::text`);
  }

  if (normalizedSubjectId) {
    params.push(normalizedSubjectId);
    whereParts.push(`event_log.subject_id::text = $${params.length}::text`);
    analysisParams.push(normalizedSubjectId);
    analysisWhereParts.push(`analysis_result.subject_id::text = $${analysisParams.length}::text`);
  }

  if (await tableExists('event_log')) {
    const cols = await getColumns('event_log');
    const idCol = cols.has('event_id') ? 'event_id' : cols.has('id') ? 'id' : null;
    const occurredCol = cols.has('occurred_at') ? 'occurred_at' : cols.has('created_at') ? 'created_at' : null;
    const ackAtExpr = cols.has('ack_at') ? 'event_log.ack_at' : 'NULL::timestamptz';
    if (idCol && cols.has('subject_id') && cols.has('event_type') && occurredCol) {
      const nextParams = [...params, normalizedLimit];
      const where = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
      const result = await db.query(
        `SELECT
           ${idCol} AS id,
           event_log.subject_id,
           event_log.event_type,
           ${cols.has('risk_level') ? 'event_log.risk_level' : cols.has('severity') ? 'event_log.severity' : `'LOW'::text`} AS risk_level,
           ${cols.has('confidence') ? 'event_log.confidence' : 'NULL::numeric'} AS confidence,
           event_log.${occurredCol} AS occurred_at,
           ${ackAtExpr} AS ack_at
         FROM public.event_log event_log
         ${subjectAccessJoin}
         ${where}
         ORDER BY event_log.${occurredCol} DESC
         LIMIT $${nextParams.length}`,
        nextParams
      );
      return result.rows.map((row) => ({
        id: Number(row.id || 0),
        subject_id: String(row.subject_id || ''),
        subjectId: String(row.subject_id || ''),
        event_type: String(row.event_type || 'UNKNOWN'),
        eventType: String(row.event_type || 'UNKNOWN'),
        risk_level: normalizeRiskLevel(row.risk_level),
        riskLevel: normalizeRiskLevel(row.risk_level),
        confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
        occurred_at: normalizeOccurredAt(row.occurred_at),
        occurredAt: normalizeOccurredAt(row.occurred_at),
        ack_at: row.ack_at ? normalizeOccurredAt(row.ack_at) : null,
        meta: {},
      }));
    }
  }

  const nextParams = [...analysisParams, normalizedLimit];
  const where = analysisWhereParts.length ? `WHERE ${analysisWhereParts.join(' AND ')}` : '';
  const result = await db.query(
    `SELECT
       analysis_id AS id,
       analysis_result.subject_id,
       COALESCE(analysis_result.event_type, 'UNKNOWN') AS event_type,
       COALESCE(analysis_result.risk_level, analysis_result.severity, 'LOW') AS risk_level,
       analysis_result.confidence,
       COALESCE(analysis_result.analyzed_at, analysis_result.created_at, NOW()) AS occurred_at
     FROM public.analysis_result
     ${analysisAccessJoin}
     ${where}
     ORDER BY COALESCE(analysis_result.analyzed_at, analysis_result.created_at, NOW()) DESC
     LIMIT $${nextParams.length}`,
    nextParams
  ).catch(() => ({ rows: [] }));

  return result.rows.map((row) => ({
    id: Number(row.id || 0),
    subject_id: String(row.subject_id || ''),
    subjectId: String(row.subject_id || ''),
    event_type: String(row.event_type || 'UNKNOWN'),
    eventType: String(row.event_type || 'UNKNOWN'),
    risk_level: normalizeRiskLevel(row.risk_level),
    riskLevel: normalizeRiskLevel(row.risk_level),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    occurred_at: normalizeOccurredAt(row.occurred_at),
    occurredAt: normalizeOccurredAt(row.occurred_at),
    ack_at: null,
    meta: {},
  }));
}

module.exports = {
  saveEvent,
  listEvents,
};
