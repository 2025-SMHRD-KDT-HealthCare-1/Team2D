const express = require('express');
const db = require('../db/pool');
const { requireAuth } = require('../middlewares/auth');
const { assertSubjectAccess } = require('../services/accessService');

const router = express.Router();

router.get('/subjects/:subjectId/stats/alerts', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const range = String(req.query?.range || '7d').trim().toLowerCase();
    const days = range === '30d' ? 30 : range === '14d' ? 14 : 7;
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);
    startDate.setDate(startDate.getDate() - (days - 1));

    const result = await db.query(
      `SELECT DATE(created_at) AS date, COUNT(*) AS count
       FROM notification
       WHERE subject_id = $1
         AND created_at >= $2
       GROUP BY DATE(created_at)
       ORDER BY DATE(created_at) ASC`,
      [subjectId, startDate]
    );

    res.json(result.rows.map((row) => ({ date: row.date, count: Number(row.count || 0) })));
  } catch (error) {
    next(error);
  }
});

module.exports = router;
