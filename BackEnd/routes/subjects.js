const express = require('express');
const db = require('../db/pool');
const { requireAuth } = require('../middlewares/auth');
const { assertSubjectAccess, createError } = require('../services/accessService');
const { getSubjectStatus } = require('../services/subjectStatusService');

const router = express.Router();
let analysisMetaPromise = null;
let currentStatusIndexPromise = null;
let subjectSchemaPromise = null;
let userSubjectSchemaPromise = null;

function normalizeRole(role) {
  return String(role || '').trim().toUpperCase();
}

function validateSubjectName(rawValue) {
  const name = String(rawValue || '').trim();
  if (!name) {
    throw createError(400, 'name is required.', 'VALIDATION_ERROR');
  }
  if (name.length > 50) {
    throw createError(400, 'name must be 1~50 characters.', 'VALIDATION_ERROR');
  }
  return name;
}

function validateSubjectAge(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return null;
  const age = Number(rawValue);
  if (!Number.isInteger(age) || age < 0 || age > 120) {
    throw createError(400, 'age must be an integer between 0 and 120.', 'VALIDATION_ERROR');
  }
  return age;
}

function validateSubjectGender(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === '') return 'U';
  const gender = String(rawValue).trim().toUpperCase();
  if (!['M', 'F', 'U'].includes(gender)) {
    throw createError(400, "gender must be one of 'M', 'F', 'U'.", 'VALIDATION_ERROR');
  }
  return gender;
}

function validateSubjectPhone(rawValue) {
  if (rawValue === undefined || rawValue === null) return null;
  const phone = String(rawValue).trim();
  if (!phone) return null;
  if (!/^[0-9+\-\s()]{7,20}$/.test(phone)) {
    throw createError(400, 'phone format is invalid.', 'VALIDATION_ERROR');
  }
  return phone;
}

function approximateBirthDateFromAge(age) {
  if (age === null) return null;
  const now = new Date();
  const year = now.getUTCFullYear() - age;
  return `${String(year).padStart(4, '0')}-01-01`;
}

async function getTableColumns(tableName) {
  const result = await db.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  return new Set(result.rows.map((row) => String(row.column_name)));
}

async function getSubjectSchema() {
  if (!subjectSchemaPromise) {
    subjectSchemaPromise = getTableColumns('subject').catch((error) => {
      subjectSchemaPromise = null;
      throw error;
    });
  }
  return subjectSchemaPromise;
}

async function getUserSubjectSchema() {
  if (!userSubjectSchemaPromise) {
    userSubjectSchemaPromise = getTableColumns('user_subject').catch((error) => {
      userSubjectSchemaPromise = null;
      throw error;
    });
  }
  return userSubjectSchemaPromise;
}

function buildSubjectSelect(columns, alias = 's') {
  if (!columns.has('subject_id')) {
    throw createError(500, 'subject table is missing subject_id.', 'SUBJECT_SCHEMA_INVALID');
  }
  if (!columns.has('name')) {
    throw createError(500, 'subject table is missing name.', 'SUBJECT_SCHEMA_INVALID');
  }

  const createdExpr = columns.has('created_at') ? `${alias}.created_at` : 'NULL::timestamptz';
  const birthExpr = columns.has('birth_date') ? `${alias}.birth_date` : 'NULL::date';
  const ageExpr = columns.has('age')
    ? `${alias}.age::int`
    : columns.has('birth_date')
      ? `CASE
           WHEN ${alias}.birth_date IS NULL THEN NULL
           ELSE EXTRACT(YEAR FROM age(current_date, ${alias}.birth_date))::int
         END`
      : 'NULL::int';
  const genderExpr = columns.has('gender') ? `${alias}.gender` : "'U'::text";
  const phoneExpr = columns.has('phone') ? `${alias}.phone` : 'NULL::text';
  const webcamIndexExpr = columns.has('webcam_index') ? `${alias}.webcam_index` : 'NULL::int';
  const webcamLabelExpr = columns.has('webcam_label') ? `${alias}.webcam_label` : 'NULL::text';

  return `SELECT
    ${alias}.subject_id,
    ${alias}.name,
    ${ageExpr} AS age,
    ${birthExpr} AS birth_date,
    ${genderExpr} AS gender,
    ${phoneExpr} AS phone,
    ${createdExpr} AS created_at,
    ${webcamIndexExpr} AS webcam_index,
    ${webcamLabelExpr} AS webcam_label`;
}

async function fetchSubjectById(subjectId, client = db, alias = 's') {
  const subjectColumns = await getSubjectSchema();
  const result = await client.query(
    `${buildSubjectSelect(subjectColumns, alias)}
     FROM subject ${alias}
     WHERE ${alias}.subject_id::text = $1::text
     LIMIT 1`,
    [subjectId]
  );
  return result.rows[0] || null;
}

function parseBirthDate(input) {
  if (input === undefined) return { provided: false, value: null };
  if (input === null || String(input).trim() === '') return { provided: true, value: null };

  const raw = String(input).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw createError(400, 'birth_date must be YYYY-MM-DD.', 'VALIDATION_ERROR');
  }

  const [yearRaw, monthRaw, dayRaw] = raw.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day
  ) {
    throw createError(400, 'birth_date is invalid.', 'VALIDATION_ERROR');
  }

  if (parsed.getTime() > Date.now()) {
    throw createError(400, 'birth_date cannot be in the future.', 'VALIDATION_ERROR');
  }

  return { provided: true, value: raw };
}

function mapCurrentLevel(rawLevel, rawType) {
  const level = String(rawLevel || '').trim().toUpperCase();
  const type = String(rawType || '').trim().toUpperCase();
  if (['HIGH', 'DANGER', 'CRITICAL'].includes(level)) return 'DANGER';
  if (['MEDIUM', 'WARNING', 'WARN'].includes(level)) return 'WARNING';
  if (['LOW', 'ALERT'].includes(level)) return 'ALERT';
  if (['NORMAL', 'SAFE', 'OK'].includes(level)) return 'NORMAL';
  if (['NORMAL', 'SAFE', 'OK', 'IDLE'].includes(type)) return 'NORMAL';
  return 'ALERT';
}

function levelMeta(level) {
  if (level === 'DANGER') return { label: 'DANGER', message: 'Danger signs detected.', shouldNotify: true };
  if (level === 'WARNING') return { label: 'WARNING', message: 'Warning signs detected.', shouldNotify: true };
  if (level === 'ALERT') return { label: 'ALERT', message: 'Alert signs detected.', shouldNotify: false };
  if (level === 'NORMAL') return { label: 'NORMAL', message: 'No recent abnormalities detected.', shouldNotify: false };
  return { label: 'NO_DATA', message: 'No recent analysis data found.', shouldNotify: false };
}

async function resolveAnalysisMeta() {
  if (!analysisMetaPromise) {
    analysisMetaPromise = (async () => {
      const colsResult = await db.query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'analysis_result'`
      );
      const cols = new Set(colsResult.rows.map((row) => String(row.column_name)));
      const pick = (...names) => names.find((name) => cols.has(name)) || null;

      return {
        subjectCol: pick('subject_id', 'subject_idx'),
        severityCol: pick('severity', 'risk_level', 'level', 'status'),
        typeCol: pick('event_type', 'label', 'type'),
        createdCol: pick('detected_at', 'created_at', 'analyzed_at', 'occurred_at'),
        analysisIdCol: pick('analysis_id', 'id'),
      };
    })().catch((error) => {
      analysisMetaPromise = null;
      throw error;
    });
  }
  return analysisMetaPromise;
}

async function ensureCurrentStatusIndexes(meta) {
  if (!currentStatusIndexPromise) {
    currentStatusIndexPromise = (async () => {
      if (meta.subjectCol && meta.createdCol) {
        await db.query(
          `CREATE INDEX IF NOT EXISTS idx_analysis_result_subject_latest
           ON public.analysis_result(${meta.subjectCol}, ${meta.createdCol} DESC)`
        );
      }
    })().catch((error) => {
      currentStatusIndexPromise = null;
      throw error;
    });
  }
  return currentStatusIndexPromise;
}

router.post('/subjects', requireAuth, async (req, res, next) => {
  const requesterRole = normalizeRole(req.auth?.role);
  if (!['GUARDIAN', 'ADMIN'].includes(requesterRole)) {
    return next(createError(403, 'Only guardians can create subjects.', 'FORBIDDEN'));
  }

  const client = await db.pool.connect();

  try {
    const subjectColumns = await getSubjectSchema();
    const userSubjectColumns = await getUserSubjectSchema();

    const name = validateSubjectName(req.body?.name);
    const age = validateSubjectAge(req.body?.age);
    const gender = validateSubjectGender(req.body?.gender);
    const storedGender = gender === 'U' ? null : gender;
    const phone = validateSubjectPhone(req.body?.phone);
    const birthDateInput = parseBirthDate(req.body?.birth_date);
    const birthDate = birthDateInput.provided ? birthDateInput.value : approximateBirthDateFromAge(age);

    const insertColumns = [];
    const insertValues = [];
    const params = [];
    const addInsertField = (column, value) => {
      insertColumns.push(column);
      params.push(value);
      insertValues.push(`$${params.length}`);
    };

    addInsertField('name', name);
    if (subjectColumns.has('age')) addInsertField('age', age);
    if (subjectColumns.has('gender')) addInsertField('gender', storedGender);
    if (subjectColumns.has('phone')) addInsertField('phone', phone);
    if (subjectColumns.has('birth_date')) addInsertField('birth_date', birthDate);
    if (subjectColumns.has('created_at')) {
      insertColumns.push('created_at');
      insertValues.push('NOW()');
    }

    await client.query('BEGIN');

    const subjectInsert = await client.query(
      `INSERT INTO subject (${insertColumns.join(', ')})
       VALUES (${insertValues.join(', ')})
       RETURNING subject_id`,
      params
    );

    const createdSubjectId = String(subjectInsert.rows[0].subject_id);

    const linkColumns = ['user_id', 'subject_id'];
    const linkValues = ['$1', '$2'];
    const linkParams = [req.auth.user_id, createdSubjectId];

    if (userSubjectColumns.has('role')) {
      linkParams.push('MAIN');
      linkColumns.push('role');
      linkValues.push(`$${linkParams.length}`);
    }
    if (userSubjectColumns.has('created_at')) {
      linkColumns.push('created_at');
      linkValues.push('NOW()');
    }

    await client.query(
      `INSERT INTO user_subject (${linkColumns.join(', ')})
       VALUES (${linkValues.join(', ')})`,
      linkParams
    );

    const subject = await fetchSubjectById(createdSubjectId, client);

    await client.query('COMMIT');

    res.status(201).json({
      subject,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally {
    client.release();
  }
});

router.get('/subjects', requireAuth, async (req, res, next) => {
  try {
    const subjectColumns = await getSubjectSchema();
    const createdOrderExpr = subjectColumns.has('created_at') ? 's.created_at DESC NULLS LAST,' : '';

    const result = await db.query(
      `${buildSubjectSelect(subjectColumns, 's')}
       FROM user_subject us
       JOIN subject s ON s.subject_id = us.subject_id
       WHERE us.user_id::text = $1::text
       ORDER BY ${createdOrderExpr} s.name ASC, s.subject_id DESC`,
      [req.auth.user_id]
    );

    res.json({ items: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/subjects/:subjectId', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const subject = await fetchSubjectById(subjectId);
    if (!subject) {
      throw createError(404, 'Subject not found.', 'SUBJECT_NOT_FOUND');
    }

    res.json(subject);
  } catch (error) {
    next(error);
  }
});

router.patch('/subjects/:subjectId', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const subjectColumns = await getSubjectSchema();
    const updates = [];
    const params = [];

    if (req.body?.name !== undefined) {
      const name = validateSubjectName(req.body?.name);
      params.push(name);
      updates.push(`name = $${params.length}`);
    }

    if (req.body?.gender !== undefined && subjectColumns.has('gender')) {
      const gender = validateSubjectGender(req.body?.gender);
      params.push(gender === 'U' ? null : gender);
      updates.push(`gender = $${params.length}`);
    }

    if (req.body?.age !== undefined && subjectColumns.has('age')) {
      const age = validateSubjectAge(req.body?.age);
      params.push(age);
      updates.push(`age = $${params.length}`);
    }

    if (req.body?.phone !== undefined && subjectColumns.has('phone')) {
      const phone = validateSubjectPhone(req.body?.phone);
      params.push(phone);
      updates.push(`phone = $${params.length}`);
    }

    const birthDate = parseBirthDate(req.body?.birth_date);
    if (birthDate.provided && subjectColumns.has('birth_date')) {
      params.push(birthDate.value);
      updates.push(`birth_date = $${params.length}`);
    }

    if (updates.length === 0) {
      throw createError(400, 'No fields to update.', 'VALIDATION_ERROR');
    }

    params.push(subjectId);
    await db.query(
      `UPDATE subject
       SET ${updates.join(', ')}
       WHERE subject_id::text = $${params.length}::text`,
      params
    );

    const subject = await fetchSubjectById(subjectId);
    if (!subject) {
      throw createError(404, 'Subject not found.', 'SUBJECT_NOT_FOUND');
    }

    res.json(subject);
  } catch (error) {
    next(error);
  }
});

router.delete('/subjects/:subjectId', requireAuth, async (req, res, next) => {
  try {
    const subjectId = Number(req.params.subjectId);
    if (!Number.isInteger(subjectId) || subjectId <= 0) {
      throw createError(400, 'subjectId must be a positive integer.', 'VALIDATION_ERROR');
    }

    const subject = await db.query('SELECT subject_id FROM subject WHERE subject_id = $1 LIMIT 1', [subjectId]);
    if (subject.rowCount === 0) {
      throw createError(404, 'Subject not found.', 'SUBJECT_NOT_FOUND');
    }

    await assertSubjectAccess(req.auth.user_id, String(subjectId));

    const deleted = await db.query('DELETE FROM subject WHERE subject_id = $1 RETURNING subject_id', [subjectId]);
    if (deleted.rowCount === 0) {
      throw createError(404, 'Subject not found.', 'SUBJECT_NOT_FOUND');
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

router.get('/subjects/:subjectId/current-status', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    await assertSubjectAccess(req.auth.user_id, subjectId);

    const meta = await resolveAnalysisMeta();
    await ensureCurrentStatusIndexes(meta);

    if (!meta.analysisIdCol || !meta.createdCol || !meta.subjectCol) {
      const noneMeta = levelMeta('NONE');
      return res.json({
        subjectId: Number(subjectId),
        level: 'NONE',
        label: noneMeta.label,
        message: noneMeta.message,
        analysisId: null,
        occurredAt: null,
        shouldNotify: false,
      });
    }

    const latest = await db.query(
      `SELECT
         ar.${meta.analysisIdCol} AS analysis_id,
         ${meta.severityCol ? `ar.${meta.severityCol}` : 'NULL::text'} AS severity,
         ${meta.typeCol ? `ar.${meta.typeCol}` : 'NULL::text'} AS event_type,
         ar.${meta.createdCol} AS occurred_at
       FROM public.analysis_result ar
       WHERE ar.${meta.subjectCol}::text = $1::text
       ORDER BY ar.${meta.createdCol} DESC
       LIMIT 1`,
      [subjectId]
    );

    if (latest.rowCount === 0) {
      const noneMeta = levelMeta('NONE');
      return res.json({
        subjectId: Number(subjectId),
        level: 'NONE',
        label: noneMeta.label,
        message: noneMeta.message,
        analysisId: null,
        occurredAt: null,
        shouldNotify: false,
      });
    }

    const row = latest.rows[0];
    const level = mapCurrentLevel(row.severity, row.event_type);
    const currentMeta = levelMeta(level);

    res.json({
      subjectId: Number(subjectId),
      level,
      label: currentMeta.label,
      message: currentMeta.message,
      analysisId: row.analysis_id ? Number(row.analysis_id) : null,
      occurredAt: row.occurred_at ? new Date(row.occurred_at).toISOString() : null,
      shouldNotify: currentMeta.shouldNotify,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/subjects/:subjectId/status', requireAuth, async (req, res, next) => {
  try {
    const { subjectId } = req.params;
    await assertSubjectAccess(req.auth.user_id, subjectId);
    const status = await getSubjectStatus(subjectId, req.auth || null);
    res.json(status);
  } catch (error) {
    next(error);
  }
});

module.exports = router;



