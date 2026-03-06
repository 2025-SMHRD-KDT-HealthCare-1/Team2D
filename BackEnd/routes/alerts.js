const express = require('express');
const db = require('../db/pool');
const { requireAuth } = require('../middlewares/auth');
const { assertSubjectAccess, createError } = require('../services/accessService');
const { resolveNotificationMeta, createOrUpdateNotification } = require('../services/notificationService');

const router = express.Router();

async function listNotifications(meta, subjectId, limit) {
  if (!meta.subjectCol || !meta.idCol || !meta.createdCol) {
    return [];
  }
  const q = `
    SELECT
      ${meta.idCol} AS notification_id,
      ${meta.idCol} AS id,
      ${meta.subjectCol} AS subject_id,
      ${meta.typeCol ? `${meta.typeCol}` : "NULL::text"} AS event_type,
      ${meta.typeCol ? `${meta.typeCol}` : "NULL::text"} AS type,
      ${meta.titleCol ? `${meta.titleCol}` : "'알림'::text"} AS title,
      ${meta.titleCol ? `${meta.titleCol}` : "'알림'::text"} AS message,
      ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS severity,
      ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS risk_level,
      ${meta.readCol ? `${meta.readCol}` : "FALSE"} AS is_read,
      ${meta.createdCol} AS created_at,
      ${meta.createdCol} AS analyzed_at,
      ${meta.createdCol} AS sent_at,
      'APP'::text AS channel
    FROM public.${meta.tableName}
    WHERE ${meta.subjectCol}::text = $1::text
    ORDER BY ${meta.createdCol} DESC
    LIMIT $2`;
  const result = await db.query(q, [subjectId, limit]);
  return result.rows;
}

async function getNotificationById(meta, notificationId, userId) {
  if (!meta.subjectCol || !meta.idCol || !meta.createdCol) {
    return null;
  }

  const result = await db.query(
    `SELECT
       ${meta.idCol} AS notification_id,
       ${meta.idCol} AS id,
       ${meta.subjectCol} AS subject_id,
       ${meta.typeCol ? `${meta.typeCol}` : "NULL::text"} AS event_type,
       ${meta.typeCol ? `${meta.typeCol}` : "NULL::text"} AS type,
       ${meta.titleCol ? `${meta.titleCol}` : "'알림'::text"} AS title,
       ${meta.titleCol ? `${meta.titleCol}` : "'알림'::text"} AS message,
       ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS severity,
       ${meta.severityCol ? `${meta.severityCol}` : "'LOW'::text"} AS risk_level,
       ${meta.readCol ? `${meta.readCol}` : "FALSE"} AS is_read,
       ${meta.createdCol} AS created_at,
       ${meta.createdCol} AS analyzed_at,
       ${meta.createdCol} AS sent_at,
       'APP'::text AS channel
     FROM public.${meta.tableName}
     WHERE ${meta.idCol}::text = $1::text
       AND ${meta.subjectCol} IN (
         SELECT subject_id
         FROM public.user_subject
         WHERE user_id = $2
       )
     LIMIT 1`,
    [notificationId, userId]
  );

  return result.rows[0] || null;
}

async function resolveAccessibleSubjectId(userId, requestedSubjectId) {
  const normalized = String(requestedSubjectId || '').trim();
  if (normalized) {
    await assertSubjectAccess(userId, normalized);
    return normalized;
  }

  const linked = await db.query(
    `SELECT subject_id
     FROM public.user_subject
     WHERE user_id = $1
     ORDER BY user_subject_id ASC
     LIMIT 1`,
    [userId]
  );
  return linked.rows[0]?.subject_id ? String(linked.rows[0].subject_id) : '';
}

router.get('/notifications', requireAuth, async (req, res, next) => {
  try {
    const meta = await resolveNotificationMeta();
    const limit = Math.max(1, Math.min(200, Number(req.query?.limit || 20)));
    const subjectId = await resolveAccessibleSubjectId(req.auth.user_id, req.query?.subject_id ?? req.query?.subjectId);
    if (!subjectId) {
      return res.json({ items: [] });
    }
    const items = await listNotifications(meta, subjectId, limit);
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

router.get('/subjects/:subjectId/notifications', requireAuth, async (req, res, next) => {
  try {
    const meta = await resolveNotificationMeta();
    const { subjectId } = req.params;
    const limit = Math.max(1, Math.min(200, Number(req.query?.limit || 20)));
    await assertSubjectAccess(req.auth.user_id, subjectId);
    const items = await listNotifications(meta, subjectId, limit);
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

router.get('/subjects/:subjectId/alerts', requireAuth, async (req, res, next) => {
  try {
    const meta = await resolveNotificationMeta();
    const { subjectId } = req.params;
    const limit = Math.max(1, Math.min(200, Number(req.query?.limit || 20)));
    await assertSubjectAccess(req.auth.user_id, subjectId);
    const items = await listNotifications(meta, subjectId, limit);
    res.json({ items });
  } catch (error) {
    next(error);
  }
});

router.get('/notifications/:id', requireAuth, async (req, res, next) => {
  try {
    const meta = await resolveNotificationMeta();
    const item = await getNotificationById(meta, req.params.id, req.auth.user_id);
    if (!item) {
      throw createError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    }
    res.json(item);
  } catch (error) {
    next(error);
  }
});

router.post('/subjects/:subjectId/notifications', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    const type = String(req.body?.type || '').trim().toUpperCase();
    const title = String(req.body?.title || '').trim();
    const severity = String(req.body?.severity || '').trim().toUpperCase();

    if (!type || !title || !['HIGH', 'MEDIUM', 'LOW'].includes(severity)) {
      throw createError(400, 'type, title, severity(HIGH|MEDIUM|LOW) are required.', 'VALIDATION_ERROR');
    }
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const created = await createOrUpdateNotification({
      subjectId,
      userId: req.auth.user_id,
      type,
      title,
      severity,
      eventTs: new Date().toISOString(),
    });

    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

router.patch('/notifications/:id/read', requireAuth, async (req, res, next) => {
  try {
    const meta = await resolveNotificationMeta();
    const { id } = req.params;
    if (!meta.idCol || !meta.readCol || !meta.subjectCol) {
      throw createError(500, 'notification table cannot be marked as read.', 'NOTIFICATION_SCHEMA_INVALID');
    }

    const updated = await db.query(
      `UPDATE public.${meta.tableName}
       SET ${meta.readCol} = TRUE
       WHERE ${meta.idCol}::text = $1::text
         AND ${meta.subjectCol} IN (
           SELECT subject_id
           FROM public.user_subject
           WHERE user_id = $2
         )
       RETURNING ${meta.idCol} AS notification_id, ${meta.readCol} AS is_read`,
      [id, req.auth.user_id]
    );

    if (updated.rowCount === 0) {
      throw createError(404, 'Notification not found.', 'NOTIFICATION_NOT_FOUND');
    }
    res.json(updated.rows[0]);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
