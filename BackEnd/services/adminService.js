const db = require('../db/pool');
const { normalizeEventType: normalizeSupportedEventType } = require('../constants/eventTypes');
const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(utc);
dayjs.extend(timezone);

const DEFAULT_EVENTS_LIMIT = 50;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const PERIODS = new Set(['day', 'week', 'month']);
const TRIAGE_EVENT_SCAN_LIMIT = 400;
const KST_TIMEZONE = 'Asia/Seoul';
const MYSQL_DATETIME_FORMAT = 'YYYY-MM-DD HH:mm:ss';

let tableExistsCache = null;
let columnExistsCache = null;
let analysisEventMetaPromise = null;
const notificationEventMetaCache = {};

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

async function columnExists(tableName, columnName) {
  if (!columnExistsCache) columnExistsCache = {};
  const key = `${tableName}.${columnName}`;
  if (columnExistsCache[key] !== undefined) return columnExistsCache[key];
  const result = await db.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name = $2
     LIMIT 1`,
    [tableName, columnName]
  );
  columnExistsCache[key] = result.rowCount > 0;
  return columnExistsCache[key];
}

function toIsoNow() {
  return new Date().toISOString();
}

function getKstNow() {
  return dayjs().tz(KST_TIMEZONE);
}

function toIsoSafe(value) {
  if (!value) return null;
  const ts = new Date(value);
  if (Number.isNaN(ts.getTime())) return null;
  return ts.toISOString();
}

function normalizePeriod(period) {
  const parsed = String(period || 'day').toLowerCase();
  return PERIODS.has(parsed) ? parsed : 'day';
}

function normalizeLimit(limitRaw, fallback = DEFAULT_EVENTS_LIMIT, max = 500) {
  const parsed = Number(limitRaw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(parsed)));
}

function normalizePage(pageRaw) {
  const parsed = Number(pageRaw);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.trunc(parsed);
}

function normalizePageSize(pageSizeRaw) {
  const parsed = Number(pageSizeRaw);
  if (!Number.isFinite(parsed)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(parsed)));
}

function normalizeEventType(typeRaw) {
  return normalizeSupportedEventType(typeRaw) || null;
}

function normalizeActorRole(actor) {
  const role = String(actor?.role || '').trim().toUpperCase();
  if (role === 'ADMIN') return 'ADMIN';
  return 'GUARDIAN';
}

function parseDateTime(valueRaw) {
  const raw = String(valueRaw || '').trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function emptyDashboardSummary() {
  return {
    totalSubjects: 0,
    totalGuardians: 0,
    alertsToday: 0,
    falsePositivesHandled: 0,
    unacknowledgedEventsToday: 0,
    highRiskEventsToday: 0,
    lastUpdatedAt: toIsoNow(),
    totals: {
      subjects: 0,
      guardians: 0,
    },
  };
}

function emptyOverview() {
  return emptyDashboardSummary();
}

async function countTodayEventLogs() {
  const hasEventLog = await tableExists('event_log');
  if (!hasEventLog) return 0;

  const start = getKstNow().startOf('day').format(MYSQL_DATETIME_FORMAT);
  const end = getKstNow().endOf('day').format(MYSQL_DATETIME_FORMAT);

  const result = await db.query(
    `SELECT COUNT(*)::int AS count
     FROM public.event_log
     WHERE occurred_at >= $1
       AND occurred_at <= $2`,
    [start, end]
  );
  return Number(result.rows[0]?.count || 0);
}

async function countTodayHighRiskEvents() {
  const hasEventLog = await tableExists('event_log');
  if (!hasEventLog) return 0;

  const start = getKstNow().startOf('day').format(MYSQL_DATETIME_FORMAT);
  const end = getKstNow().endOf('day').format(MYSQL_DATETIME_FORMAT);

  const result = await db.query(
    `SELECT COUNT(*)::int AS count
     FROM public.event_log
     WHERE occurred_at >= $1
       AND occurred_at <= $2
       AND UPPER(COALESCE(risk_level::text, '')) IN ('HIGH', 'CRITICAL', 'DANGER')`,
    [start, end]
  );
  return Number(result.rows[0]?.count || 0);
}

async function countTodayUnacknowledgedEvents() {
  return countTodayUnacknowledgedEventsByActor(null);
}

async function countTodayUnacknowledgedEventsByActor(actor = null) {
  const hasEventLog = await tableExists('event_log');
  let ackColumn = null;
  const role = normalizeActorRole(actor);
  if (hasEventLog) {
    if (role === 'ADMIN' && (await columnExists('event_log', 'admin_ack_at'))) {
      ackColumn = 'admin_ack_at';
    } else if (role === 'GUARDIAN' && (await columnExists('event_log', 'guardian_ack_at'))) {
      ackColumn = 'guardian_ack_at';
    } else if (await columnExists('event_log', 'ack_at')) {
      ackColumn = 'ack_at';
    }
  }

  if (hasEventLog && ackColumn) {
    const start = getKstNow().startOf('day').format(MYSQL_DATETIME_FORMAT);
    const end = getKstNow().endOf('day').format(MYSQL_DATETIME_FORMAT);
    const result = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM public.event_log
       WHERE occurred_at >= $1
         AND occurred_at <= $2
         AND ${ackColumn} IS NULL`,
      [start, end]
    );
    return Number(result.rows[0]?.count || 0);
  }

  const hasNotification = await tableExists('notification');
  if (hasNotification && (await columnExists('notification', 'is_read'))) {
    const start = getKstNow().startOf('day').format(MYSQL_DATETIME_FORMAT);
    const end = getKstNow().endOf('day').format(MYSQL_DATETIME_FORMAT);
    const timeCol = (await columnExists('notification', 'created_at'))
      ? 'created_at'
      : (await columnExists('notification', 'sent_at'))
        ? 'sent_at'
        : (await columnExists('notification', 'analyzed_at'))
          ? 'analyzed_at'
          : null;

    if (!timeCol) return 0;

    const result = await db.query(
      `SELECT COUNT(*)::int AS count
       FROM public.notification
       WHERE ${timeCol} >= $1
         AND ${timeCol} <= $2
         AND COALESCE(is_read, FALSE) = FALSE`,
      [start, end]
    );
    return Number(result.rows[0]?.count || 0);
  }

  return 0;
}

async function countHandledFalsePositives() {
  const hasTable = await tableExists('false_positive_log');
  if (!hasTable) return 0;

  const result = await db.query(
    `SELECT COUNT(*)::int AS count
     FROM public.false_positive_log
     WHERE UPPER(COALESCE(status, '')) IN ('CONFIRMED', 'RESOLVED', 'REJECTED')`
  );
  return Number(result.rows[0]?.count || 0);
}

async function getDashboardSummary(actor = null) {
  const hasSubject = await tableExists('subject');
  const hasUsers = await tableExists('users');

  const [subjectsCountResult, guardiansCountResult, alertsToday, unacknowledgedEventsToday, falsePositivesHandled] = await Promise.all([
    hasSubject ? db.query('SELECT COUNT(*)::int AS count FROM public.subject') : Promise.resolve({ rows: [{ count: 0 }] }),
    hasUsers
      ? db.query(
          `SELECT COUNT(*)::int AS count
           FROM public.users
           WHERE UPPER(COALESCE(role::text, '')) = 'GUARDIAN'`
        )
      : Promise.resolve({ rows: [{ count: 0 }] }),
    countTodayEventLogs(),
    countTodayUnacknowledgedEventsByActor(actor),
    countHandledFalsePositives(),
  ]);

  const totalSubjects = Number(subjectsCountResult.rows[0]?.count || 0);
  const totalGuardians = Number(guardiansCountResult.rows[0]?.count || 0);

  return {
    totalSubjects,
    totalGuardians,
    alertsToday,
    falsePositivesHandled,
    unacknowledgedEventsToday,
    highRiskEventsToday: unacknowledgedEventsToday,
    lastUpdatedAt: toIsoNow(),
    totals: {
      subjects: totalSubjects,
      guardians: totalGuardians,
    },
  };
}

async function getOverview(actor = null) {
  return getDashboardSummary(actor);
}

function formatGuardianSummaryRow(row, fallbackStatus = 'OK') {
  const guardianCount = Number(row?.guardian_count || 0);
  const hasMainGuardian = Boolean(row?.has_main_guardian);
  const phone = row?.main_guardian_phone == null ? null : String(row.main_guardian_phone).trim() || null;
  const statusLabel =
    String(row?.status_label || '').trim().toUpperCase() ||
    (guardianCount === 0 ? 'NO_GUARDIAN' : !hasMainGuardian ? 'NO_MAIN_GUARDIAN' : !phone ? 'PHONE_MISSING' : fallbackStatus);

  return {
    guardian_count: guardianCount,
    has_main_guardian: hasMainGuardian,
    main_guardian:
      row?.main_guardian_user_id != null
        ? {
            user_id: Number(row.main_guardian_user_id),
            name: row.main_guardian_name ? String(row.main_guardian_name) : '',
            phone,
          }
        : null,
    status_label: statusLabel,
  };
}

async function getGuardianSummaryBySubjectIds(subjectIds) {
  const normalizedIds = Array.from(
    new Set(
      (Array.isArray(subjectIds) ? subjectIds : [])
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value > 0)
    )
  );

  if (normalizedIds.length === 0) {
    return new Map();
  }

  const inClause = normalizedIds.map((_, index) => `$${index + 1}`).join(', ');

  const userSubjectColumns = await db.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'user_subject'`
  );
  const userSubjectCols = new Set(userSubjectColumns.rows.map((row) => String(row.column_name)));
  const hasRole = userSubjectCols.has('role');
  const hasCreatedAt = userSubjectCols.has('created_at');

  const result = await db.query(
    `WITH guardian_links AS (
       SELECT
         us.subject_id,
         us.user_id,
         ${hasRole ? 'UPPER(COALESCE(us.role::text, \'\'))' : '\'\'::text'} AS relation_role,
         ${hasCreatedAt ? 'us.created_at' : 'NULL::timestamptz'} AS linked_at,
         u.name,
         u.phone
       FROM public.user_subject us
       JOIN public.users u ON u.user_id = us.user_id
       WHERE us.subject_id IN (${inClause})
         AND UPPER(COALESCE(u.role::text, '')) = 'GUARDIAN'
     ),
     guardian_counts AS (
       SELECT subject_id, COUNT(*)::int AS guardian_count
       FROM guardian_links
       GROUP BY subject_id
     ),
     ranked_guardians AS (
       SELECT
         gl.*,
         ROW_NUMBER() OVER (
           PARTITION BY gl.subject_id
           ORDER BY
             CASE WHEN gl.relation_role = 'MAIN' THEN 0 ELSE 1 END,
             gl.linked_at ASC NULLS LAST,
             gl.user_id ASC
         ) AS rn
       FROM guardian_links gl
     )
     SELECT
       s.subject_id,
       COALESCE(gc.guardian_count, 0) AS guardian_count,
       COALESCE(EXISTS (
         SELECT 1
         FROM guardian_links gl2
         WHERE gl2.subject_id = s.subject_id
           AND gl2.relation_role = 'MAIN'
       ), FALSE) AS has_main_guardian,
       rg.user_id AS main_guardian_user_id,
       rg.name AS main_guardian_name,
       rg.phone AS main_guardian_phone,
       CASE
         WHEN COALESCE(gc.guardian_count, 0) = 0 THEN 'NO_GUARDIAN'
         WHEN NOT COALESCE(EXISTS (
           SELECT 1
           FROM guardian_links gl3
           WHERE gl3.subject_id = s.subject_id
             AND gl3.relation_role = 'MAIN'
         ), FALSE) THEN 'NO_MAIN_GUARDIAN'
         WHEN COALESCE(NULLIF(TRIM(rg.phone), ''), '') = '' THEN 'PHONE_MISSING'
         ELSE 'OK'
       END AS status_label
     FROM public.subject s
     LEFT JOIN guardian_counts gc ON gc.subject_id = s.subject_id
     LEFT JOIN ranked_guardians rg ON rg.subject_id = s.subject_id AND rg.rn = 1
      WHERE s.subject_id IN (${inClause})`,
     normalizedIds
   );

  const summaryMap = new Map();
  for (const row of result.rows) {
    summaryMap.set(Number(row.subject_id), formatGuardianSummaryRow(row));
  }
  return summaryMap;
}

async function getTargets() {
  const hasSubject = await tableExists('subject');
  if (!hasSubject) return [];

  const result = await db.query(
    `SELECT
       s.subject_id AS "subjectId",
       s.name,
       s.age,
       s.gender,
       s.created_at AS "createdAt"
     FROM public.subject s
     ORDER BY s.created_at DESC`
  );

  let guardianSummaryMap = new Map();
  try {
    guardianSummaryMap = await getGuardianSummaryBySubjectIds(result.rows.map((row) => row.subjectId));
  } catch (error) {
    console.warn('[admin][targets] guardian summary failed', error?.message || error);
  }

  return result.rows.map((row) => ({
    subjectId: row.subjectId,
    name: row.name,
    age: row.age,
    gender: row.gender,
    createdAt: toIsoSafe(row.createdAt) || toIsoNow(),
    guardian_summary:
      guardianSummaryMap.get(Number(row.subjectId)) ||
      formatGuardianSummaryRow({
        guardian_count: 0,
        has_main_guardian: false,
        main_guardian_user_id: null,
        main_guardian_name: null,
        main_guardian_phone: null,
        status_label: 'NO_GUARDIAN',
      }),
  }));
}

function mapEventRow(row) {
  return {
    eventId: row.eventId != null ? String(row.eventId) : row.analysisId != null ? String(row.analysisId) : null,
    analysisId: row.analysisId !== null && row.analysisId !== undefined ? Number(row.analysisId) : null,
    sourceType: row.sourceType || 'unknown',
    eventType: row.eventType || 'UNKNOWN',
    riskLevel: row.riskLevel || null,
    confidence: row.confidence !== null && row.confidence !== undefined ? Number(row.confidence) : null,
    occurredAt: row.occurredAt ? new Date(row.occurredAt).toISOString() : toIsoNow(),
    subjectId: row.subjectId || null,
    subjectName: row.subjectName || null,
    ackAt: row.ackAt ? new Date(row.ackAt).toISOString() : null,
  };
}

async function resolveAnalysisEventMeta() {
  if (!analysisEventMetaPromise) {
    analysisEventMetaPromise = (async () => {
      const colsResult = await db.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'analysis_result'`
      );
      const cols = new Set(colsResult.rows.map((row) => String(row.column_name)));
      const pick = (...names) => names.find((name) => cols.has(name)) || null;

      const hasSubject = await tableExists('subject');

      return {
        analysisIdCol: pick('analysis_id', 'id'),
        eventTypeCol: pick('event_type', 'label', 'type'),
        riskCol: pick('risk_level', 'severity', 'level', 'status'),
        confidenceCol: pick('confidence', 'score'),
        occurredCol: pick('analyzed_at', 'detected_at', 'created_at', 'occurred_at'),
        subjectCol: pick('subject_id', 'subject_idx'),
        canJoinSubject: hasSubject,
      };
    })().catch((error) => {
      analysisEventMetaPromise = null;
      throw error;
    });
  }
  return analysisEventMetaPromise;
}

async function getAnalysisEvents({ from, to, type, page, pageSize, limit }) {
  const meta = await resolveAnalysisEventMeta();
  if (!meta.occurredCol) {
    return { items: [], total: 0 };
  }

  const analysisIdExpr = meta.analysisIdCol ? `ar.${meta.analysisIdCol}` : 'NULL::bigint';
  const eventTypeExpr = meta.eventTypeCol ? `COALESCE(ar.${meta.eventTypeCol}, 'UNKNOWN')` : `'UNKNOWN'::text`;
  const riskExpr = meta.riskCol ? `ar.${meta.riskCol}` : 'NULL::text';
  const confidenceExpr = meta.confidenceCol ? `ar.${meta.confidenceCol}` : 'NULL::numeric';
  const occurredExpr = `ar.${meta.occurredCol}`;

  let joins = '';
  let subjectExpr = 'NULL::bigint';
  let subjectNameExpr = 'NULL::text';

  if (meta.subjectCol && meta.canJoinSubject) {
    joins = `LEFT JOIN public.subject s ON s.subject_id = ar.${meta.subjectCol}`;
    subjectExpr = `ar.${meta.subjectCol}`;
    subjectNameExpr = 's.name';
  } else if (meta.subjectCol) {
    subjectExpr = `ar.${meta.subjectCol}`;
  }

  const filters = [];
  const params = [];
  if (from) {
    params.push(from);
    filters.push(`${occurredExpr} >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    filters.push(`${occurredExpr} <= $${params.length}::timestamptz`);
  }
  if (type && meta.eventTypeCol) {
    params.push(type);
    filters.push(`UPPER(COALESCE(ar.${meta.eventTypeCol}, '')) = $${params.length}`);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const fromClause = `FROM public.analysis_result ar ${joins}`;
  const baseSelect = `SELECT
    ${analysisIdExpr} AS "eventId",
    ${analysisIdExpr} AS "analysisId",
    'analysis' AS "sourceType",
    ${eventTypeExpr} AS "eventType",
    ${riskExpr} AS "riskLevel",
    ${confidenceExpr} AS "confidence",
    ${occurredExpr} AS "occurredAt",
    ${subjectExpr} AS "subjectId",
    ${subjectNameExpr} AS "subjectName"
  ${fromClause}
  ${whereClause}`;

  if (page && pageSize) {
    const countResult = await db.query(
      `SELECT COUNT(*)::int AS count
       ${fromClause}
       ${whereClause}`,
      params
    );

    const listParams = [...params, pageSize, (page - 1) * pageSize];
    const listResult = await db.query(
      `${baseSelect}
       ORDER BY ${occurredExpr} DESC NULLS LAST
       LIMIT $${listParams.length - 1}
       OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: listResult.rows.map(mapEventRow),
      total: Number(countResult.rows[0]?.count || 0),
    };
  }

  const listParams = [...params, limit || DEFAULT_EVENTS_LIMIT];
  const result = await db.query(
    `${baseSelect}
     ORDER BY ${occurredExpr} DESC NULLS LAST
     LIMIT $${listParams.length}`,
    listParams
  );

  return { items: result.rows.map(mapEventRow), total: result.rowCount };
}

async function getEventLogEvents({ from, to, type, page, pageSize, limit, actor = null }) {
  const hasEventLog = await tableExists('event_log');
  if (!hasEventLog) return { items: [], total: 0 };
  const role = normalizeActorRole(actor);
  const ackColumn =
    role === 'ADMIN'
      ? (await columnExists('event_log', 'admin_ack_at'))
        ? 'el.admin_ack_at'
        : (await columnExists('event_log', 'ack_at'))
          ? 'el.ack_at'
          : 'NULL'
      : (await columnExists('event_log', 'guardian_ack_at'))
        ? 'el.guardian_ack_at'
        : (await columnExists('event_log', 'ack_at'))
          ? 'el.ack_at'
          : 'NULL';

  const filters = [];
  const params = [];
  if (from) {
    params.push(from);
    filters.push(`el.occurred_at >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    filters.push(`el.occurred_at <= $${params.length}::timestamptz`);
  }
  if (type) {
    params.push(type);
    filters.push(`UPPER(COALESCE(el.event_type, '')) = $${params.length}`);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const fromClause = `FROM public.event_log el
    LEFT JOIN public.subject s ON s.subject_id = el.subject_id`;
  const baseSelect = `SELECT
    el.event_id AS "eventId",
    NULL::bigint AS "analysisId",
    'event' AS "sourceType",
    COALESCE(el.event_type, 'UNKNOWN') AS "eventType",
    el.risk_level AS "riskLevel",
    el.confidence AS "confidence",
    el.occurred_at AS "occurredAt",
    el.subject_id AS "subjectId",
    s.name AS "subjectName",
    ${ackColumn} AS "ackAt"
  ${fromClause}
  ${whereClause}`;

  if (page && pageSize) {
    const countResult = await db.query(
      `SELECT COUNT(*)::int AS count
       ${fromClause}
       ${whereClause}`,
      params
    );

    const listParams = [...params, pageSize, (page - 1) * pageSize];
    const listResult = await db.query(
      `${baseSelect}
       ORDER BY el.occurred_at DESC, el.event_id DESC
       LIMIT $${listParams.length - 1}
       OFFSET $${listParams.length}`,
      listParams
    );

    return {
      items: listResult.rows.map(mapEventRow),
      total: Number(countResult.rows[0]?.count || 0),
    };
  }

  const listParams = [...params, limit || DEFAULT_EVENTS_LIMIT];
  const result = await db.query(
    `${baseSelect}
     ORDER BY el.occurred_at DESC, el.event_id DESC
     LIMIT $${listParams.length}`,
    listParams
  );

  return { items: result.rows.map(mapEventRow), total: result.rowCount };
}

async function getNotificationEvents(tableName, { from, to, type, page, pageSize, limit }) {
  if (!notificationEventMetaCache[tableName]) {
    notificationEventMetaCache[tableName] = (async () => {
      const colsResult = await db.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [tableName]
      );
      const cols = new Set(colsResult.rows.map((row) => String(row.column_name)));
      const hasSubjectTable = await tableExists('subject');
      return { cols, hasSubjectTable };
    })().catch((error) => {
      delete notificationEventMetaCache[tableName];
      throw error;
    });
  }

  const { cols, hasSubjectTable } = await notificationEventMetaCache[tableName];
  const has = (name) => cols.has(name);
  const eventTypeExpr = has('alert_type') && has('event_type')
    ? `COALESCE(n.alert_type, n.event_type, 'UNKNOWN')`
    : has('alert_type')
      ? `COALESCE(n.alert_type, 'UNKNOWN')`
      : has('event_type')
        ? `COALESCE(n.event_type, 'UNKNOWN')`
        : `'UNKNOWN'::text`;
  const riskExpr = has('severity') && has('risk_level')
    ? `COALESCE(n.severity, n.risk_level, NULL)`
    : has('severity')
      ? 'n.severity'
      : has('risk_level')
        ? 'n.risk_level'
        : 'NULL::text';
  const occurredExpr = has('created_at') && has('sent_at') && has('analyzed_at')
    ? 'COALESCE(n.created_at, n.sent_at, n.analyzed_at, NOW())'
    : has('created_at')
      ? 'COALESCE(n.created_at, NOW())'
      : has('sent_at')
        ? 'COALESCE(n.sent_at, NOW())'
        : has('analyzed_at')
          ? 'COALESCE(n.analyzed_at, NOW())'
          : 'NOW()';
  const subjectExpr = has('subject_id') ? 'n.subject_id' : 'NULL::bigint';
  const eventIdExpr = has('notification_id')
    ? 'n.notification_id'
    : has('id')
      ? 'n.id'
      : 'NULL::bigint';
  const canJoinSubject = has('subject_id') && hasSubjectTable;

  const filters = [];
  const params = [];
  if (from) {
    params.push(from);
    filters.push(`${occurredExpr} >= $${params.length}::timestamptz`);
  }
  if (to) {
    params.push(to);
    filters.push(`${occurredExpr} <= $${params.length}::timestamptz`);
  }
  if (type && (has('alert_type') || has('event_type'))) {
    params.push(type);
    filters.push(`UPPER(${eventTypeExpr}) = $${params.length}`);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const fromClause = `FROM public.${tableName} n ${canJoinSubject ? 'LEFT JOIN public.subject s ON s.subject_id = n.subject_id' : ''}`;
  const baseSelect = `SELECT
     ${eventIdExpr} AS "eventId",
     NULL::bigint AS "analysisId",
     'notification' AS "sourceType",
     ${eventTypeExpr} AS "eventType",
     ${riskExpr} AS "riskLevel",
     NULL::numeric AS "confidence",
     ${occurredExpr} AS "occurredAt",
     ${subjectExpr} AS "subjectId",
     ${canJoinSubject ? 's.name' : 'NULL::text'} AS "subjectName"
   ${fromClause}
   ${whereClause}`;

  if (page && pageSize) {
    const countResult = await db.query(`SELECT COUNT(*)::int AS count ${fromClause} ${whereClause}`, params);
    const listParams = [...params, pageSize, (page - 1) * pageSize];
    const listResult = await db.query(
      `${baseSelect}
       ORDER BY ${occurredExpr} DESC
       LIMIT $${listParams.length - 1}
       OFFSET $${listParams.length}`,
      listParams
    );
    return {
      items: listResult.rows.map(mapEventRow),
      total: Number(countResult.rows[0]?.count || 0),
    };
  }

  const listParams = [...params, limit || DEFAULT_EVENTS_LIMIT];
  const result = await db.query(
    `${baseSelect}
     ORDER BY ${occurredExpr} DESC
     LIMIT $${listParams.length}`,
    listParams
  );
  return { items: result.rows.map(mapEventRow), total: result.rowCount };
}

async function fetchEvents({
  from = null,
  to = null,
  type = null,
  page = null,
  pageSize = null,
  limit = DEFAULT_EVENTS_LIMIT,
  actor = null,
} = {}) {
  const hasEventLog = await tableExists('event_log');
  if (hasEventLog) {
    const eventLog = await getEventLogEvents({ from, to, type, page, pageSize, limit, actor });
    if (eventLog.items.length > 0 || Number(eventLog.total || 0) > 0) return eventLog;
  }

  const hasNotification = await tableExists('notification');
  if (hasNotification) {
    const notification = await getNotificationEvents('notification', { from, to, type, page, pageSize, limit });
    if (notification.items.length > 0 || Number(notification.total || 0) > 0) return notification;
  }

  const hasAnalysis = await tableExists('analysis_result');
  if (hasAnalysis) {
    const analysis = await getAnalysisEvents({ from, to, type, page, pageSize, limit });
    if (analysis.items.length > 0 || Number(analysis.total || 0) > 0) return analysis;
  }

  return { items: [], total: 0 };
}

async function getEvents(input, actor = null) {
  const query = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const isHistoryMode = ['from', 'to', 'type', 'page', 'pageSize'].some((key) => query[key] !== undefined);

  if (isHistoryMode) {
    const page = normalizePage(query.page);
    const pageSize = normalizePageSize(query.pageSize);
    const from = parseDateTime(query.from);
    const to = parseDateTime(query.to);
    const type = normalizeEventType(query.type);
    const result = await fetchEvents({ from, to, type, page, pageSize, actor });
    return {
      items: result.items,
      page,
      pageSize,
      total: result.total,
    };
  }

  const limit = normalizeLimit(typeof input === 'object' ? query.limit : input);
  const result = await fetchEvents({ limit, actor });
  return result.items;
}

function emptyStatistics(period = 'day') {
  return {
    period: normalizePeriod(period),
    series: [],
  };
}

function emptyEventHistory(pageRaw, pageSizeRaw) {
  return {
    items: [],
    page: normalizePage(pageRaw),
    pageSize: normalizePageSize(pageSizeRaw),
    total: 0,
  };
}

function formatTwoDigits(value) {
  return String(value).padStart(2, '0');
}

function createTimeKey(date, period) {
  const year = date.year();
  const month = formatTwoDigits(date.month() + 1);
  const day = formatTwoDigits(date.date());
  if (period === 'day') {
    return `${year}-${month}-${day} ${formatTwoDigits(date.hour())}`;
  }
  return `${year}-${month}-${day}`;
}

function formatStatsLabel(date, period) {
  if (period === 'day') {
    return formatTwoDigits(date.hour());
  }
  return `${formatTwoDigits(date.month() + 1)}-${formatTwoDigits(date.date())}`;
}

function getStatsWindow(period) {
  const now = getKstNow();
  if (period === 'week') {
    const start = now.startOf('day').subtract(6, 'day');
    return {
      start,
      endExclusive: now.startOf('day').add(1, 'day'),
      slotCount: 7,
      slotFactory(index) {
        return start.add(index, 'day');
      },
    };
  }
  if (period === 'month') {
    const start = now.startOf('day').subtract(29, 'day');
    return {
      start,
      endExclusive: now.startOf('day').add(1, 'day'),
      slotCount: 30,
      slotFactory(index) {
        return start.add(index, 'day');
      },
    };
  }

  const start = now.startOf('day');
  return {
    start,
    endExclusive: start.add(1, 'day'),
    slotCount: 24,
    slotFactory(index) {
      return start.add(index, 'hour');
    },
  };
}

async function getStatistics(periodRaw) {
  const hasEventLog = await tableExists('event_log');
  if (!hasEventLog) return emptyStatistics(periodRaw);

  const period = normalizePeriod(periodRaw);
  const window = getStatsWindow(period);
  const slots = [];
  const slotMap = new Map();

  for (let index = 0; index < window.slotCount; index += 1) {
    const slotDate = window.slotFactory(index);
    const key = createTimeKey(slotDate, period);
    const entry = {
      label: formatStatsLabel(slotDate, period),
      fall: 0,
      wander: 0,
      inactive: 0,
      total: 0,
    };
    slots.push(entry);
    slotMap.set(key, entry);
  }

  const result = await db.query(
    `SELECT occurred_at, event_type
     FROM event_log
     WHERE occurred_at >= $1
       AND occurred_at < $2
     ORDER BY occurred_at ASC`,
    [window.start.format(MYSQL_DATETIME_FORMAT), window.endExclusive.format(MYSQL_DATETIME_FORMAT)]
  );

  for (const row of result.rows) {
    const occurredAt = row.occurred_at || row.occurredAt;
    if (!occurredAt) continue;

    const bucketDate = dayjs(occurredAt).tz(KST_TIMEZONE);
    if (!bucketDate.isValid()) continue;
    const normalizedBucket = period === 'day' ? bucketDate.startOf('hour') : bucketDate.startOf('day');

    const entry = slotMap.get(createTimeKey(normalizedBucket, period));
    if (!entry) continue;

    const eventType = normalizeEventType(row.event_type || row.eventType);
    if (eventType === 'FALL') entry.fall += 1;
    else if (eventType === 'WANDER') entry.wander += 1;
    else if (eventType === 'INACTIVE') entry.inactive += 1;
    else continue;

    entry.total += 1;
  }

  return {
    period,
    series: slots,
  };
}

function resolveRiskScore(eventType, riskLevel) {
  const type = String(eventType || '').toUpperCase();
  const risk = String(riskLevel || '').toUpperCase();

  let score = 0;
  if (type.includes('FALL')) score += 100;
  else if (type.includes('WANDER')) score += 60;
  else if (type.includes('INACTIVE')) score += 40;
  else score += 10;

  if (risk === 'HIGH' || risk === 'CRITICAL' || risk === 'DANGER') score += 30;
  else if (risk === 'MEDIUM' || risk === 'WARNING') score += 15;
  else if (risk === 'LOW') score += 5;
  return score;
}

function recencyWeight(occurredAt) {
  if (!occurredAt) return 0;
  const ts = new Date(occurredAt).getTime();
  if (Number.isNaN(ts)) return 0;
  const mins = Math.max(0, (Date.now() - ts) / 60000);
  if (mins <= 10) return 1;
  if (mins <= 30) return 0.7;
  if (mins <= 60) return 0.4;
  if (mins <= 180) return 0.2;
  return 0.1;
}

function statusLabelFromScore(score) {
  if (score >= 100) return 'DANGER';
  if (score >= 60) return 'WARNING';
  if (score >= 30) return 'ALERT';
  return 'NORMAL';
}

async function getTriage(limitRaw) {
  const limit = normalizeLimit(limitRaw, 100, 200);
  const [targets, events] = await Promise.all([getTargets(), getEvents(TRIAGE_EVENT_SCAN_LIMIT)]);
  const eventBySubject = new Map();

  for (const item of events) {
    const key = String(item.subjectId || '');
    if (!key || eventBySubject.has(key)) continue;
    eventBySubject.set(key, item);
  }

  const rows = targets.map((target) => {
    const event = eventBySubject.get(String(target.subjectId)) || null;
    const score = Math.round(resolveRiskScore(event?.eventType, event?.riskLevel) * recencyWeight(event?.occurredAt));

    return {
      subjectId: target.subjectId,
      subjectName: target.name,
      score,
      statusLabel: statusLabelFromScore(score),
      lastEventAt: event?.occurredAt || null,
      lastEventType: event?.eventType || null,
    };
  });

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.lastEventAt || '').localeCompare(String(a.lastEventAt || ''));
  });
  return rows.slice(0, limit);
}

module.exports = {
  getDashboardSummary,
  getOverview,
  getTargets,
  getEvents,
  getStatistics,
  getTriage,
  emptyDashboardSummary,
  emptyOverview,
  emptyStatistics,
  emptyEventHistory,
};
