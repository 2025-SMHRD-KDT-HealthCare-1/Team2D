const db = require('../db/pool');

function createError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

async function getSubjectLink(userId, subjectId) {
  const result = await db.query(
    `SELECT user_subject_id, user_id, subject_id, role
     FROM user_subject
     WHERE user_id = $1 AND subject_id = $2
     LIMIT 1`,
    [userId, subjectId]
  );

  return result.rows[0] || null;
}

async function isAdminUser(userId) {
  const result = await db.query(
    `SELECT role
     FROM users
     WHERE user_id = $1
     LIMIT 1`,
    [userId]
  );
  return String(result.rows[0]?.role || '').toUpperCase() === 'ADMIN';
}

async function assertSubjectAccess(userId, subjectId, mainOnly = false) {
  if (await isAdminUser(userId)) {
    return { user_id: userId, subject_id: subjectId, role: 'ADMIN' };
  }

  const link = await getSubjectLink(userId, subjectId);
  if (!link) {
    throw createError(403, 'No access to this subject.', 'SUBJECT_ACCESS_DENIED');
  }

  if (mainOnly && link.role !== 'MAIN') {
    throw createError(403, 'MAIN role required.', 'SUBJECT_MAIN_REQUIRED');
  }

  return link;
}

async function assertAnalysisAccess(userId, analysisId) {
  if (await isAdminUser(userId)) {
    return;
  }

  const result = await db.query(
    `SELECT ar.analysis_id
     FROM analysis_result ar
     JOIN user_subject us ON us.subject_id = ar.subject_id
     WHERE ar.analysis_id = $1 AND us.user_id = $2
     LIMIT 1`,
    [analysisId, userId]
  ).catch(() => ({ rowCount: 0 }));

  if (result.rowCount === 0) {
    throw createError(403, 'No access to this analysis.', 'ANALYSIS_ACCESS_DENIED');
  }
}

module.exports = {
  createError,
  assertSubjectAccess,
  assertAnalysisAccess,
};
