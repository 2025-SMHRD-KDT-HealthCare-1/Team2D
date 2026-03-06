const express = require('express');
const db = require('../db/pool');
const { requireAuth } = require('../middlewares/auth');
const { assertSubjectAccess } = require('../services/accessService');
const { resolveNotificationMeta } = require('../services/notificationService');

const router = express.Router();

function evaluateStatus(severityRaw) {
  const severity = String(severityRaw || '').toUpperCase();
  if (severity === 'HIGH' || severity === 'CRITICAL' || severity === 'DANGER') return 'DANGER';
  if (severity === 'MEDIUM' || severity === 'WARNING') return 'WARNING';
  return 'SAFE';
}

async function listAlerts(subjectId) {
  const meta = await resolveNotificationMeta();
  if (!meta.tableName || !meta.subjectCol || !meta.idCol || !meta.createdCol) {
    return [];
  }

  const eventExpr = meta.typeCol || meta.eventTypeCol || "'UNKNOWN'";
  const titleExpr = meta.titleCol || meta.messageCol || "'Alert'";
  const severityExpr = meta.severityCol || meta.riskLevelCol || "'LOW'";
  const readExpr = meta.readCol || 'FALSE';

  const result = await db.query(
    `SELECT
       ${meta.idCol} AS notification_id,
       COALESCE(${eventExpr}, 'UNKNOWN') AS event_type,
       COALESCE(${titleExpr}, 'Alert') AS title,
       COALESCE(${severityExpr}, 'LOW') AS severity,
       ${meta.createdCol} AS created_at,
       COALESCE(${readExpr}, FALSE) AS is_read
     FROM ${meta.tableName}
     WHERE ${meta.subjectCol} = $1
     ORDER BY ${meta.createdCol} DESC
     LIMIT 5`,
    [subjectId]
  );

  return result.rows;
}

router.get('/summary', requireAuth, async (req, res, next) => {
  try {
    const subjectIdRaw = String(req.query?.subjectId || '').trim();

    const subjectResult = subjectIdRaw
      ? await db.query(
          `SELECT subject_id, name
           FROM subject
           WHERE subject_id = $1
           LIMIT 1`,
          [subjectIdRaw]
        )
      : await db.query(
          `SELECT s.subject_id, s.name
           FROM user_subject us
           JOIN subject s ON s.subject_id = us.subject_id
           WHERE us.user_id = $1
           ORDER BY s.created_at DESC
           LIMIT 1`,
          [req.auth.user_id]
        );

    if (subjectResult.rowCount === 0) {
      return res.json({
        subjectId: '',
        subjectName: '',
        status: 'SAFE',
        recentEventCount: 0,
        alerts: [],
        lastUpdatedAt: new Date().toISOString(),
      });
    }

    const subjectId = String(subjectResult.rows[0].subject_id);
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const alerts = (await listAlerts(subjectId)).map((row) => ({
      id: String(row.notification_id),
      type: String(row.event_type || 'UNKNOWN'),
      title: String(row.title || 'Alert'),
      severity: String(row.severity || 'LOW').toUpperCase(),
      createdAt: new Date(row.created_at).toISOString(),
      isUnread: !Boolean(row.is_read),
    }));

    const latestSeverity = alerts[0]?.severity || 'LOW';
    const recentEventCount = alerts.filter((item) => item.isUnread).length;

    return res.json({
      subjectId,
      subjectName: String(subjectResult.rows[0].name || ''),
      status: evaluateStatus(latestSeverity),
      recentEventCount,
      alerts,
      lastUpdatedAt: alerts[0]?.createdAt || new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
