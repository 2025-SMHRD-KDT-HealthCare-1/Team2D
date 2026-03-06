const express = require('express');
const db = require('../db/pool');
const { normalizeEventType } = require('../constants/eventTypes');
const { requireAuth, requireRole } = require('../middlewares/auth');
const { assertSubjectAccess, createError } = require('../services/accessService');
const { resolveNotificationMeta } = require('../services/notificationService');

const router = express.Router();

const FALSE_POSITIVE_STATUS = {
  PENDING: 'PENDING',
  IN_REVIEW: 'IN_REVIEW',
  RESOLVED: 'RESOLVED',
  REJECTED: 'REJECTED',
};

let falsePositiveSchemaReady = false;
let falsePositiveColumnsPromise = null;

async function loadFalsePositiveColumns() {
  falsePositiveColumnsPromise = db
    .query(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'false_positive_log'`
    )
    .then((result) => new Set(result.rows.map((row) => String(row.column_name))))
    .catch((error) => {
      falsePositiveColumnsPromise = null;
      throw error;
    });
  return falsePositiveColumnsPromise;
}

async function getFalsePositiveColumns() {
  if (!falsePositiveColumnsPromise) {
    return loadFalsePositiveColumns();
  }
  return falsePositiveColumnsPromise;
}

async function refreshFalsePositiveColumns() {
  falsePositiveColumnsPromise = null;
  return getFalsePositiveColumns();
}

async function runSchemaStep(sql) {
  try {
    await db.query(sql);
  } catch (error) {
    console.warn('[false-positives] schema step skipped', error?.message || error);
  }
}

async function ensureFalsePositiveSchema() {
  if (falsePositiveSchemaReady) return;

  await db.query(
    `CREATE TABLE IF NOT EXISTS public.false_positive_log (
      report_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      subject_id BIGINT REFERENCES public.subject(subject_id) ON DELETE CASCADE,
      reported_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
      reporter_user_id BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
      notification_id BIGINT REFERENCES public.notification(notification_id) ON DELETE SET NULL,
      event_id BIGINT REFERENCES public.event_log(event_id) ON DELETE SET NULL,
      reason TEXT,
      reason_code TEXT,
      note TEXT,
      comment TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
      action_note TEXT,
      resolved_by_admin_id BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
      reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`
  );

  await runSchemaStep(
    `UPDATE public.false_positive_log
     SET reporter_user_id = COALESCE(reporter_user_id, reported_by),
         reason_code = COALESCE(reason_code, reason),
         comment = COALESCE(comment, note),
         status = CASE
           WHEN UPPER(COALESCE(status, '')) = 'CONFIRMED' THEN 'RESOLVED'
           WHEN UPPER(COALESCE(status, '')) IN ('PENDING', 'IN_REVIEW', 'RESOLVED', 'REJECTED') THEN UPPER(status)
           ELSE 'PENDING'
         END`
  );

  await refreshFalsePositiveColumns();
  falsePositiveSchemaReady = true;
}

function parseLimit(rawLimit, defaultValue = 50, maxValue = 100) {
  const parsed = Number.parseInt(String(rawLimit ?? ''), 10);
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.max(1, Math.min(maxValue, parsed));
}

function normalizeOptionalText(value) {
  const normalized = String(value || '').trim();
  return normalized || null;
}

function normalizeFalsePositiveStatus(value, { allowPending = true } = {}) {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'CONFIRMED') return FALSE_POSITIVE_STATUS.RESOLVED;
  if (normalized === FALSE_POSITIVE_STATUS.IN_REVIEW) return FALSE_POSITIVE_STATUS.IN_REVIEW;
  if (normalized === FALSE_POSITIVE_STATUS.RESOLVED) return FALSE_POSITIVE_STATUS.RESOLVED;
  if (normalized === FALSE_POSITIVE_STATUS.REJECTED) return FALSE_POSITIVE_STATUS.REJECTED;
  if (allowPending && normalized === FALSE_POSITIVE_STATUS.PENDING) return FALSE_POSITIVE_STATUS.PENDING;
  return '';
}

function normalizeReportRow(row) {
  const status = normalizeFalsePositiveStatus(row.status) || FALSE_POSITIVE_STATUS.PENDING;
  return {
    report_id: Number(row.report_id),
    subject_id: row.subject_id !== null && row.subject_id !== undefined ? Number(row.subject_id) : null,
    reporter_user_id:
      row.reporter_user_id !== null && row.reporter_user_id !== undefined
        ? Number(row.reporter_user_id)
        : row.reported_by !== null && row.reported_by !== undefined
          ? Number(row.reported_by)
          : null,
    notification_id: row.notification_id !== null && row.notification_id !== undefined ? Number(row.notification_id) : null,
    event_id: row.event_id !== null && row.event_id !== undefined ? Number(row.event_id) : null,
    reason_code: row.reason_code || row.reason || null,
    comment: row.comment || row.note || null,
    status,
    action_note: row.action_note || null,
    resolved_by_admin_id:
      row.resolved_by_admin_id !== null && row.resolved_by_admin_id !== undefined ? Number(row.resolved_by_admin_id) : null,
    reported_at: row.reported_at,
    resolved_at: row.resolved_at || null,
    created_at: row.created_at,
    reported_by_name: row.reported_by_name || null,
    resolved_by_admin_name: row.resolved_by_admin_name || null,
  };
}

async function resolveEventReference({ notificationId, eventId, subjectId }) {
  const numericNotificationId = Number(notificationId);
  if (Number.isInteger(numericNotificationId) && numericNotificationId > 0) {
    const meta = await resolveNotificationMeta();
    if (!meta.idCol || !meta.subjectCol) {
      throw createError(500, 'notification table schema is invalid.', 'NOTIFICATION_SCHEMA_INVALID');
    }

    const eventTypeExpr = meta.typeCol && meta.eventTypeCol
      ? `COALESCE(${meta.eventTypeCol}, ${meta.typeCol})`
      : meta.eventTypeCol
        ? `${meta.eventTypeCol}`
        : meta.typeCol
          ? `${meta.typeCol}`
          : `NULL::text`;

    const notification = await db.query(
      `SELECT
         ${meta.idCol} AS notification_id,
         ${meta.subjectCol} AS subject_id,
         ${eventTypeExpr} AS event_type
       FROM public.${meta.tableName}
       WHERE ${meta.idCol} = $1
       LIMIT 1`,
      [numericNotificationId]
    );

    if (notification.rowCount === 0) {
      throw createError(400, 'notification_id is invalid.', 'VALIDATION_ERROR');
    }

    const row = notification.rows[0];
    const resolvedType = normalizeEventType(row.event_type);
    if (!resolvedType) {
      throw createError(400, 'False report can only be created for FALL, WANDER, or INACTIVE alerts/events.', 'UNSUPPORTED_FALSE_REPORT_EVENT');
    }

    if (subjectId && String(row.subject_id) !== String(subjectId)) {
      throw createError(400, 'notification reference does not match subject_id.', 'VALIDATION_ERROR');
    }

    return {
      subjectId: Number(row.subject_id),
      notificationId: Number(row.notification_id),
      eventId: Number.isInteger(Number(eventId)) && Number(eventId) > 0 ? Number(eventId) : null,
      eventType: resolvedType,
    };
  }

  const numericEventId = Number(eventId);
  if (Number.isInteger(numericEventId) && numericEventId > 0) {
    const eventLog = await db.query(
      `SELECT event_id, subject_id, event_type
       FROM public.event_log
       WHERE event_id = $1
       LIMIT 1`,
      [numericEventId]
    );

    if (eventLog.rowCount === 0) {
      throw createError(400, 'event_id is invalid.', 'VALIDATION_ERROR');
    }

    const row = eventLog.rows[0];
    const resolvedType = normalizeEventType(row.event_type);
    if (!resolvedType) {
      throw createError(400, 'False report can only be created for FALL, WANDER, or INACTIVE alerts/events.', 'UNSUPPORTED_FALSE_REPORT_EVENT');
    }

    if (subjectId && String(row.subject_id) !== String(subjectId)) {
      throw createError(400, 'event reference does not match subject_id.', 'VALIDATION_ERROR');
    }

    return {
      subjectId: Number(row.subject_id),
      notificationId: null,
      eventId: Number(row.event_id),
      eventType: resolvedType,
    };
  }

  throw createError(400, 'notification_id or event_id is required.', 'VALIDATION_ERROR');
}

async function findDuplicateFalseReport({ subjectId, notificationId, eventId }) {
  const params = [subjectId];
  const predicates = [`subject_id = $1`];

  if (notificationId) {
    params.push(notificationId);
    predicates.push(`notification_id = $${params.length}`);
  }

  if (eventId) {
    params.push(eventId);
    predicates.push(`event_id = $${params.length}`);
  }

  const duplicate = await db.query(
    `SELECT
       report_id,
       subject_id,
       reporter_user_id,
       reported_by,
       notification_id,
       event_id,
       reason_code,
       reason,
       comment,
       note,
       status,
       action_note,
       resolved_by_admin_id,
       reported_at,
       resolved_at,
       created_at
     FROM public.false_positive_log
     WHERE ${predicates.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT 1`,
    params
  );

  return duplicate.rowCount > 0 ? normalizeReportRow(duplicate.rows[0]) : null;
}

async function insertFalsePositive({ subjectId, reporterUserId, notificationId, eventId, reasonCode, comment }) {
  await ensureFalsePositiveSchema();

  const duplicate = await findDuplicateFalseReport({
    subjectId,
    notificationId,
    eventId,
  });

  if (duplicate) {
    throw createError(409, 'A false report has already been submitted for this item.', 'FALSE_REPORT_DUPLICATED');
  }

  const inserted = await db.query(
    `INSERT INTO public.false_positive_log (
      subject_id,
      reported_by,
      reporter_user_id,
      notification_id,
      event_id,
      reason,
      reason_code,
      note,
      comment,
      status,
      reported_at,
      created_at
    )
    VALUES ($1, $2, $2, $3, $4, $5, $5, $6, $6, $7, NOW(), NOW())
    RETURNING
      report_id,
      subject_id,
      reporter_user_id,
      reported_by,
      notification_id,
      event_id,
      reason_code,
      reason,
      comment,
      note,
      status,
      action_note,
      resolved_by_admin_id,
      reported_at,
      resolved_at,
      created_at`,
    [
      subjectId,
      reporterUserId,
      notificationId,
      eventId,
      reasonCode,
      comment,
      FALSE_POSITIVE_STATUS.PENDING,
    ]
  );

  return normalizeReportRow(inserted.rows[0]);
}

async function listFalseReports({ subjectId, limit, notificationId = null, eventId = null }) {
  await ensureFalsePositiveSchema();
  const columns = await getFalsePositiveColumns();
  const has = (name) => columns.has(name);

  const params = [subjectId];
  const filters = [`fpl.subject_id = $1`];

  if (notificationId) {
    if (!has('notification_id')) {
      return [];
    }
    params.push(notificationId);
    filters.push(`fpl.notification_id = $${params.length}`);
  }

  if (eventId) {
    if (!has('event_id')) {
      return [];
    }
    params.push(eventId);
    filters.push(`fpl.event_id = $${params.length}`);
  }

  params.push(limit);

  const result = await db.query(
    `SELECT
       fpl.report_id,
       fpl.subject_id,
       ${has('reporter_user_id') ? 'fpl.reporter_user_id' : 'NULL::bigint AS reporter_user_id'},
       fpl.reported_by,
       ${has('notification_id') ? 'fpl.notification_id' : 'NULL::bigint AS notification_id'},
       ${has('event_id') ? 'fpl.event_id' : 'NULL::bigint AS event_id'},
       ${has('reason_code') ? 'fpl.reason_code' : 'NULL::text AS reason_code'},
       fpl.reason,
       ${has('comment') ? 'fpl.comment' : 'NULL::text AS comment'},
       fpl.note,
       fpl.status,
       ${has('action_note') ? 'fpl.action_note' : 'NULL::text AS action_note'},
       ${has('resolved_by_admin_id') ? 'fpl.resolved_by_admin_id' : 'NULL::bigint AS resolved_by_admin_id'},
       fpl.reported_at,
       ${has('resolved_at') ? 'fpl.resolved_at' : 'NULL::timestamptz AS resolved_at'},
       fpl.created_at
     FROM public.false_positive_log fpl
     WHERE ${filters.join(' AND ')}
     ORDER BY fpl.created_at DESC
     LIMIT $${params.length}`,
    params
  );

  return result.rows.map(normalizeReportRow);
}

async function listFalsePositivesForAdmin(status) {
  await ensureFalsePositiveSchema();
  const columns = await getFalsePositiveColumns();
  const has = (name) => columns.has(name);

  const params = [];
  let whereClause = '';
  const normalizedStatus = normalizeFalsePositiveStatus(status);
  if (normalizedStatus) {
    params.push(normalizedStatus);
    whereClause = `WHERE UPPER(COALESCE(fpl.status::text, '')) = $${params.length}`;
  }

  const result = await db.query(
    `SELECT
       fpl.report_id,
       fpl.subject_id,
       ${has('reporter_user_id') ? 'fpl.reporter_user_id' : 'NULL::bigint AS reporter_user_id'},
       fpl.reported_by,
       ${has('notification_id') ? 'fpl.notification_id' : 'NULL::bigint AS notification_id'},
       ${has('event_id') ? 'fpl.event_id' : 'NULL::bigint AS event_id'},
       ${has('reason_code') ? 'fpl.reason_code' : 'NULL::text AS reason_code'},
       fpl.reason,
       ${has('comment') ? 'fpl.comment' : 'NULL::text AS comment'},
       fpl.note,
       fpl.status,
       ${has('action_note') ? 'fpl.action_note' : 'NULL::text AS action_note'},
       ${has('resolved_by_admin_id') ? 'fpl.resolved_by_admin_id' : 'NULL::bigint AS resolved_by_admin_id'},
       fpl.reported_at,
       ${has('resolved_at') ? 'fpl.resolved_at' : 'NULL::timestamptz AS resolved_at'},
       fpl.created_at,
       reporter.name AS reported_by_name,
       ${has('resolved_by_admin_id') ? 'resolver.name' : 'NULL::text AS resolved_by_admin_name'}
     FROM public.false_positive_log fpl
     LEFT JOIN public.users reporter
       ON reporter.user_id = COALESCE(${has('reporter_user_id') ? 'fpl.reporter_user_id' : 'NULL::bigint'}, fpl.reported_by)
     ${has('resolved_by_admin_id') ? 'LEFT JOIN public.users resolver ON resolver.user_id = fpl.resolved_by_admin_id' : ''}
     ${whereClause}
     ORDER BY fpl.created_at DESC`,
    params
  );

  return result.rows.map(normalizeReportRow);
}

router.post(
  '/subjects/:subjectId/false-report',
  requireRole('GUARDIAN', {
    message: '愿由ъ옄???ㅽ깘 ?좉퀬瑜??앹꽦?????놁뒿?덈떎. 泥섎━留?媛?ν빀?덈떎.',
    code: 'FALSE_REPORT_CREATE_FORBIDDEN',
  }),
  async (req, res, next) => {
    try {
      const { subjectId } = req.params;
      await assertSubjectAccess(req.auth.user_id, subjectId);

      const reference = await resolveEventReference({
        notificationId: req.body?.notification_id ?? req.body?.notificationId ?? null,
        eventId: req.body?.event_id ?? req.body?.eventId ?? null,
        subjectId,
      });

      const created = await insertFalsePositive({
        subjectId: reference.subjectId,
        reporterUserId: req.auth.user_id,
        notificationId: reference.notificationId,
        eventId: reference.eventId,
        reasonCode: normalizeOptionalText(req.body?.reason_code ?? req.body?.reason) || 'OTHER',
        comment: normalizeOptionalText(req.body?.comment ?? req.body?.detail ?? req.body?.note),
      });

      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/false-reports',
  requireRole('GUARDIAN', {
    message: '愿由ъ옄???ㅽ깘 ?좉퀬瑜??앹꽦?????놁뒿?덈떎. 泥섎━留?媛?ν빀?덈떎.',
    code: 'FALSE_REPORT_CREATE_FORBIDDEN',
  }),
  async (req, res, next) => {
    try {
      const subjectId = String(req.body?.subject_id ?? req.body?.subjectId ?? '').trim();
      if (!subjectId) {
        throw createError(400, 'subject_id is required.', 'VALIDATION_ERROR');
      }

      await assertSubjectAccess(req.auth.user_id, subjectId);

      const reference = await resolveEventReference({
        notificationId: req.body?.notification_id ?? req.body?.notificationId ?? null,
        eventId: req.body?.event_id ?? req.body?.eventId ?? null,
        subjectId,
      });

      const created = await insertFalsePositive({
        subjectId: reference.subjectId,
        reporterUserId: req.auth.user_id,
        notificationId: reference.notificationId,
        eventId: reference.eventId,
        reasonCode: normalizeOptionalText(req.body?.reason_code ?? req.body?.reason) || 'OTHER',
        comment: normalizeOptionalText(req.body?.comment ?? req.body?.detail ?? req.body?.note),
      });

      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  }
);

router.get('/subjects/:subjectId/false-reports', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    const limit = parseLimit(req.query?.limit, 50, 200);
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const notificationId = normalizeOptionalText(req.query?.notification_id ?? req.query?.notificationId);
    const eventId = normalizeOptionalText(req.query?.event_id ?? req.query?.eventId);

    res.json(
      await listFalseReports({
        subjectId,
        limit,
        notificationId: notificationId ? Number(notificationId) : null,
        eventId: eventId ? Number(eventId) : null,
      })
    );
  } catch (error) {
    next(error);
  }
});

router.get('/false-reports', requireAuth, async (req, res, next) => {
  try {
    const subjectId = String(req.query?.subject_id ?? req.query?.subjectId ?? '').trim();
    if (!subjectId) {
      return res.json([]);
    }

    const limit = parseLimit(req.query?.limit, 50, 200);
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const notificationId = normalizeOptionalText(req.query?.notification_id ?? req.query?.notificationId);
    const eventId = normalizeOptionalText(req.query?.event_id ?? req.query?.eventId);

    res.json(
      await listFalseReports({
        subjectId,
        limit,
        notificationId: notificationId ? Number(notificationId) : null,
        eventId: eventId ? Number(eventId) : null,
      })
    );
  } catch (error) {
    next(error);
  }
});

router.get(
  '/false-positives',
  requireRole('ADMIN', {
    message: '蹂댄샇?먮뒗 ?꾩껜 ?ㅽ깘 泥섎━ ?댁뿭??議고쉶?????놁뒿?덈떎.',
    code: 'FALSE_REPORT_LIST_FORBIDDEN',
  }),
  async (req, res, next) => {
    try {
      const items = await listFalsePositivesForAdmin(req.query?.status);
      res.json({ items });
    } catch (error) {
      next(error);
    }
  }
);

async function updateFalsePositiveAdmin(req, res, next) {
  try {
    await ensureFalsePositiveSchema();
    const columns = await getFalsePositiveColumns();
    const has = (name) => columns.has(name);

    const { fpId } = req.params;
    const status = normalizeFalsePositiveStatus(req.body?.status, { allowPending: false });
    const actionNote = normalizeOptionalText(req.body?.action_note ?? req.body?.actionNote ?? req.body?.note);

    if (!status && !actionNote) {
      throw createError(400, 'status or action_note is required.', 'VALIDATION_ERROR');
    }

    const params = [];
    const updates = [];

    if (status) {
      params.push(status);
      updates.push(`status = $${params.length}`);
    }

    if (actionNote !== null && has('action_note')) {
      params.push(actionNote);
      updates.push(`action_note = $${params.length}`);
    }

    if ((status === FALSE_POSITIVE_STATUS.RESOLVED || status === FALSE_POSITIVE_STATUS.REJECTED) && has('resolved_by_admin_id')) {
      params.push(req.auth.user_id);
      updates.push(`resolved_by_admin_id = $${params.length}`);
      if (has('resolved_at')) {
        updates.push('resolved_at = NOW()');
      }
    } else if (status === FALSE_POSITIVE_STATUS.IN_REVIEW) {
      if (has('resolved_by_admin_id')) {
        updates.push('resolved_by_admin_id = NULL');
      }
      if (has('resolved_at')) {
        updates.push('resolved_at = NULL');
      }
    }

    if (updates.length === 0) {
      throw createError(400, 'No updatable fields are available in false_positive_log.', 'VALIDATION_ERROR');
    }

    params.push(fpId);
    const updateResult = await db.query(
      `UPDATE public.false_positive_log
       SET ${updates.join(', ')}
       WHERE report_id = $${params.length}`,
      params
    );

    if (updateResult.rowCount === 0) {
      throw createError(404, 'False positive report not found.', 'FALSE_POSITIVE_NOT_FOUND');
    }

    const result = await db.query(
      `SELECT
         report_id,
         subject_id,
         ${has('reporter_user_id') ? 'reporter_user_id' : 'NULL::bigint AS reporter_user_id'},
         reported_by,
         ${has('notification_id') ? 'notification_id' : 'NULL::bigint AS notification_id'},
         ${has('event_id') ? 'event_id' : 'NULL::bigint AS event_id'},
         ${has('reason_code') ? 'reason_code' : 'NULL::text AS reason_code'},
         reason,
         ${has('comment') ? 'comment' : 'NULL::text AS comment'},
         note,
         status,
         ${has('action_note') ? 'action_note' : 'NULL::text AS action_note'},
         ${has('resolved_by_admin_id') ? 'resolved_by_admin_id' : 'NULL::bigint AS resolved_by_admin_id'},
         reported_at,
         ${has('resolved_at') ? 'resolved_at' : 'NULL::timestamptz AS resolved_at'},
         created_at
       FROM public.false_positive_log
       WHERE report_id = $1
       LIMIT 1`,
      [fpId]
    );

    if (result.rowCount === 0) {
      throw createError(404, 'False positive report not found.', 'FALSE_POSITIVE_NOT_FOUND');
    }

    res.json(normalizeReportRow(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

router.patch(
  '/false-reports/:fpId/resolve',
  requireRole('ADMIN', {
    message: '蹂댄샇?먮뒗 ?ㅽ깘??泥섎━?????놁뒿?덈떎. ?좉퀬留?媛?ν빀?덈떎.',
    code: 'FALSE_REPORT_RESOLVE_FORBIDDEN',
  }),
  updateFalsePositiveAdmin
);
router.patch(
  '/false-positives/:fpId',
  requireRole('ADMIN', {
    message: '蹂댄샇?먮뒗 ?ㅽ깘??泥섎━?????놁뒿?덈떎. ?좉퀬留?媛?ν빀?덈떎.',
    code: 'FALSE_REPORT_RESOLVE_FORBIDDEN',
  }),
  updateFalsePositiveAdmin
);
router.patch(
  '/false-reports/:fpId',
  requireRole('ADMIN', {
    message: '蹂댄샇?먮뒗 ?ㅽ깘??泥섎━?????놁뒿?덈떎. ?좉퀬留?媛?ν빀?덈떎.',
    code: 'FALSE_REPORT_RESOLVE_FORBIDDEN',
  }),
  updateFalsePositiveAdmin
);

module.exports = router;



