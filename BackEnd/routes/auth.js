const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../db/pool');
const { getSessionConfig } = require('../config/env');
const { requireAuth } = require('../middlewares/auth');
const { createError } = require('../services/accessService');

const router = express.Router();

const BCRYPT_SALT_ROUNDS = 10;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGIN_ID_REGEX = /^[a-zA-Z0-9_]+$/;
const PHONE_REGEX = /^[0-9]{10,11}$/;
let usersColumnsPromise = null;

async function hashPassword(password) {
  return bcrypt.hash(String(password), BCRYPT_SALT_ROUNDS);
}

function legacyHashPassword(password) {
  return crypto.createHash('sha256').update(String(password)).digest('base64url').slice(0, 12);
}

function isBcryptHash(value) {
  const hash = String(value || '');
  return /^\$2[aby]\$/.test(hash);
}

async function getUsersColumns() {
  if (!usersColumnsPromise) {
    usersColumnsPromise = db
      .query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'users'`
      )
      .then((result) => new Set(result.rows.map((row) => String(row.column_name))))
      .catch((error) => {
        usersColumnsPromise = null;
        throw error;
      });
  }
  return usersColumnsPromise;
}

function buildUserSelectColumns(columns) {
  return {
    user_id: columns.has('user_id') ? 'user_id' : 'NULL::text AS user_id',
    login_id: columns.has('login_id')
      ? 'login_id'
      : columns.has('user_id')
        ? 'user_id::text AS login_id'
        : 'NULL::text AS login_id',
    email: columns.has('email') ? 'email' : 'NULL::text AS email',
    password: columns.has('password') ? 'password' : "''::text AS password",
    name: columns.has('name') ? 'name' : "'User'::text AS name",
    role: columns.has('role') ? 'role' : "'GUARDIAN'::text AS role",
    status: columns.has('status') ? 'status' : "'ACTIVE'::text AS status",
    created_at: columns.has('created_at') ? 'created_at' : 'NOW() AS created_at',
    last_login_at: columns.has('last_login_at') ? 'last_login_at' : 'NULL::timestamptz AS last_login_at',
    phone: columns.has('phone') ? 'phone' : 'NULL::text AS phone',
  };
}

function buildBaseSelect(columns) {
  const select = buildUserSelectColumns(columns);
  return `SELECT
    ${select.user_id},
    ${select.login_id},
    ${select.email},
    ${select.password},
    ${select.name},
    ${select.phone},
    ${select.role},
    ${select.status},
    ${select.created_at},
    ${select.last_login_at}
  FROM users`;
}

async function findUserForSession(sessionUser) {
  const usersColumns = await getUsersColumns();
  const baseSelect = buildBaseSelect(usersColumns);
  const userId = String(sessionUser?.user_id || '').trim();
  const loginId = String(sessionUser?.login_id || '').trim().toLowerCase();
  const email = String(sessionUser?.email || '').trim().toLowerCase();

  if (userId && usersColumns.has('user_id')) {
    const byUserId = await db.query(`${baseSelect} WHERE user_id::text = $1 LIMIT 1`, [userId]);
    if (byUserId.rowCount > 0) return byUserId.rows[0];
  }

  if (loginId && usersColumns.has('login_id')) {
    const byLoginId = await db.query(`${baseSelect} WHERE LOWER(login_id) = $1 LIMIT 1`, [loginId]);
    if (byLoginId.rowCount > 0) return byLoginId.rows[0];
  }

  if (email && usersColumns.has('email')) {
    const byEmail = await db.query(`${baseSelect} WHERE LOWER(email) = $1 LIMIT 1`, [email]);
    if (byEmail.rowCount > 0) return byEmail.rows[0];
  }

  return null;
}

async function findUserForLogin(identifierRaw) {
  const identifier = String(identifierRaw || '').trim().toLowerCase();
  const columns = await getUsersColumns();
  const baseSelect = buildBaseSelect(columns);

  if (!columns.has('login_id') && !columns.has('email') && !columns.has('user_id')) {
    throw createError(500, 'users table has no login key column.', 'AUTH_SCHEMA_INVALID');
  }

  if (columns.has('login_id')) {
    const byLoginId = await db.query(`${baseSelect} WHERE LOWER(login_id) = $1 LIMIT 1`, [identifier]);
    if (byLoginId.rowCount > 0) return byLoginId.rows[0];
  }

  if (columns.has('email')) {
    const byEmail = await db.query(`${baseSelect} WHERE LOWER(email) = $1 LIMIT 1`, [identifier]);
    if (byEmail.rowCount > 0) return byEmail.rows[0];
  }

  if (columns.has('user_id')) {
    const byUserId = await db.query(`${baseSelect} WHERE LOWER(user_id::text) = $1 LIMIT 1`, [identifier]);
    if (byUserId.rowCount > 0) return byUserId.rows[0];
  }

  return null;
}

async function migratePasswordHashIfPossible(user, plainPassword) {
  const usersColumns = await getUsersColumns();
  if (!usersColumns.has('password')) return false;

  const userId = String(user?.user_id || '').trim();
  const loginId = String(user?.login_id || '').trim();
  const email = String(user?.email || '').trim().toLowerCase();
  if (!userId && !loginId && !email) return false;

  const nextHash = await hashPassword(plainPassword);

  let where = '';
  let key = '';
  if (userId && usersColumns.has('user_id')) {
    where = 'user_id = $2';
    key = userId;
  } else if (loginId && usersColumns.has('login_id')) {
    where = 'login_id = $2';
    key = loginId;
  } else if (email && usersColumns.has('email')) {
    where = 'LOWER(email) = $2';
    key = email;
  } else {
    return false;
  }

  await db.query(
    `UPDATE users
     SET password = $1
     WHERE ${where}`,
    [nextHash, key]
  );
  return true;
}

async function verifyPasswordWithMigration(user, inputPassword) {
  const plainInput = String(inputPassword || '');
  const storedPassword = String(user?.password || '');

  if (!plainInput || !storedPassword) {
    return { matched: false, strategy: 'empty' };
  }

  if (isBcryptHash(storedPassword)) {
    const matched = await bcrypt.compare(plainInput, storedPassword);
    return { matched, strategy: 'bcrypt' };
  }

  if (plainInput === storedPassword) {
    try {
      const migrated = await migratePasswordHashIfPossible(user, plainInput);
      return { matched: true, strategy: migrated ? 'plain+migrated' : 'plain+no-migration' };
    } catch (error) {
      console.warn('[auth][login] password migration skipped', {
        user_id: user?.user_id || null,
        reason: 'plain_migration_failed',
        code: error?.code || null,
        constraint: error?.constraint || null,
      });
      return { matched: true, strategy: 'plain+no-migration' };
    }
  }

  if (legacyHashPassword(plainInput) === storedPassword) {
    try {
      const migrated = await migratePasswordHashIfPossible(user, plainInput);
      return { matched: true, strategy: migrated ? 'legacy+migrated' : 'legacy+no-migration' };
    } catch (error) {
      console.warn('[auth][login] password migration skipped', {
        user_id: user?.user_id || null,
        reason: 'legacy_migration_failed',
        code: error?.code || null,
        constraint: error?.constraint || null,
      });
      return { matched: true, strategy: 'legacy+no-migration' };
    }
  }

  return { matched: false, strategy: 'mismatch' };
}

function normalizeRole(roleRaw) {
  return String(roleRaw || 'GUARDIAN').trim().toUpperCase();
}

function validateEmail(emailRaw) {
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    throw createError(400, 'Invalid email format.', 'INVALID_EMAIL');
  }
  return email;
}

function sanitizeUser(row) {
  const normalizedRole = normalizeRole(row.role);
  return {
    user_id: String(row.user_id),
    login_id: String(row.login_id || row.user_id || ''),
    email: String(row.email),
    name: String(row.name),
    phone: row.phone == null ? null : String(row.phone),
    role: normalizedRole,
    status: String(row.status || 'ACTIVE').toUpperCase(),
    created_at: row.created_at,
    last_login_at: row.last_login_at ?? null,
  };
}

function validateSignupBody(rawBody, usersColumns = null) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {};
  const login_id = String(body.login_id || '').trim().toLowerCase();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const name = String(body.name || '').trim();
  const phone = String(body.phone || '').replace(/[^0-9]/g, '');
  const role = normalizeRole(body.role);
  const fieldErrors = {};
  const needLoginId = !usersColumns || usersColumns.has('login_id');
  const needEmail = !usersColumns || usersColumns.has('email');
  const needPassword = !usersColumns || usersColumns.has('password');
  const needName = !usersColumns || usersColumns.has('name');
  const needPhone = usersColumns ? usersColumns.has('phone') : true;
  const needRole = !usersColumns || usersColumns.has('role');

  if (needLoginId && !login_id) {
    fieldErrors.login_id = 'login_id is required.';
  } else if (needLoginId && (login_id.length < 4 || login_id.length > 20)) {
    fieldErrors.login_id = 'login_id must be 4~20 characters.';
  } else if (needLoginId && !LOGIN_ID_REGEX.test(login_id)) {
    fieldErrors.login_id = 'login_id can only include letters, numbers, and underscore(_).';
  }

  if (needEmail && !email) {
    fieldErrors.email = 'email is required.';
  } else if (needEmail && !EMAIL_REGEX.test(email)) {
    fieldErrors.email = 'email format is invalid.';
  }

  if (needPassword && !password) {
    fieldErrors.password = 'password is required.';
  } else if (needPassword && (password.length < 8 || password.length > 64)) {
    fieldErrors.password = 'password must be 8~64 characters.';
  }

  if (needName && !name) {
    fieldErrors.name = 'name is required.';
  }

  if (needPhone && !phone) {
    fieldErrors.phone = 'phone is required.';
  } else if (needPhone && !PHONE_REGEX.test(phone)) {
    fieldErrors.phone = 'phone must be 10~11 digits.';
  }

  if (needRole && !role) {
    fieldErrors.role = "role is required and must be 'GUARDIAN' or 'ADMIN'.";
  } else if (needRole && !['GUARDIAN', 'ADMIN'].includes(role)) {
    fieldErrors.role = "role must be 'GUARDIAN' or 'ADMIN'.";
  }

  return {
    payload: { login_id, email, password, name, phone, role: role || 'GUARDIAN' },
    fieldErrors,
  };
}

function detectUniqueConflictField(error) {
  const constraint = String(error?.constraint || '').toLowerCase();
  const detail = String(error?.detail || '').toLowerCase();
  if (constraint.includes('email') || detail.includes('(email)')) return 'email';
  if (constraint.includes('login_id') || constraint.includes('loginid') || detail.includes('(login_id)')) return 'login_id';
  return 'unknown';
}

router.get('/signup/check-login-id', async (req, res) => {
  try {
    const usersColumns = await getUsersColumns();
    const loginId = String(req.query?.login_id || '').trim().toLowerCase();

    if (!loginId) {
      return res.status(400).json({
        available: false,
        message: 'login_id is required.',
      });
    }

    if (loginId.length < 4 || loginId.length > 20 || !LOGIN_ID_REGEX.test(loginId)) {
      return res.status(400).json({
        available: false,
        message: 'login_id must be 4~20 characters and can include only letters, numbers, underscore(_).',
      });
    }

    const targetColumn = usersColumns.has('login_id') ? 'login_id' : usersColumns.has('user_id') ? 'user_id::text' : null;
    if (!targetColumn) {
      return res.status(500).json({
        available: false,
        message: 'users table has no login key column.',
      });
    }

    const exists = await db.query(
      `SELECT 1
       FROM users
       WHERE LOWER(${targetColumn}) = $1
       LIMIT 1`,
      [loginId]
    );

    return res.json({
      available: exists.rowCount === 0,
      message: exists.rowCount === 0 ? '사용 가능한 아이디입니다.' : '이미 사용 중인 아이디입니다.',
    });
  } catch (error) {
    console.error('[auth][signup][check-login-id] failed', {
      code: error?.code,
      message: error?.message,
    });
    return res.status(500).json({
      available: false,
      message: '아이디 중복 확인 중 오류가 발생했습니다.',
    });
  }
});

router.post('/signup', async (req, res) => {
  console.log('[auth][signup] start');

  try {
    const usersColumns = await getUsersColumns();
    const { payload, fieldErrors } = validateSignupBody(req.body, usersColumns);
    if (Object.keys(fieldErrors).length > 0) {
      const firstFieldMessage = Object.values(fieldErrors)[0];
      return res.status(400).json({
        message: String(firstFieldMessage || 'Signup validation failed.'),
        fieldErrors,
      });
    }

    const insertUser = async (passwordHash) => {
      const cols = [];
      const values = [];
      const params = [];
      const add = (col, value) => {
        cols.push(col);
        params.push(value);
        values.push(`$${params.length}`);
      };

      if (usersColumns.has('login_id')) add('login_id', payload.login_id);
      if (usersColumns.has('email')) add('email', payload.email);
      if (usersColumns.has('password')) add('password', passwordHash);
      if (usersColumns.has('name')) add('name', payload.name);
      if (usersColumns.has('phone')) add('phone', payload.phone);
      if (usersColumns.has('role')) add('role', payload.role);
      if (usersColumns.has('status')) add('status', 'ACTIVE');

      if (cols.length === 0) {
        throw createError(500, 'users table has no writable columns.', 'AUTH_SCHEMA_INVALID');
      }

      const select = buildUserSelectColumns(usersColumns);
      return db.query(
        `INSERT INTO users (${cols.join(', ')})
         VALUES (${values.join(', ')})
         RETURNING
           ${select.user_id},
           ${select.login_id},
           ${select.email},
           ${select.name},
           ${select.phone},
           ${select.role},
           ${select.status}`,
        params
      );
    };

    let inserted;
    try {
      const bcryptHash = await hashPassword(payload.password);
      inserted = await insertUser(bcryptHash);
    } catch (insertError) {
      if (insertError?.code === '23514' && String(insertError?.constraint || '').toLowerCase().includes('password')) {
        const legacyHash = legacyHashPassword(payload.password);
        inserted = await insertUser(legacyHash);
      } else {
        throw insertError;
      }
    }

    const created = inserted.rows[0];
    return res.status(201).json({
      user_id: String(created.user_id),
      login_id: String(created.login_id || created.user_id || ''),
      email: String(created.email || ''),
      name: String(created.name || ''),
      phone: String(created.phone || ''),
      role: String(created.role || 'GUARDIAN'),
      status: String(created.status || 'ACTIVE'),
    });
  } catch (error) {
    console.error('[auth][signup] failed', {
      code: error?.code,
      constraint: error?.constraint,
      message: error?.message,
    });

    if (error?.code === '23505') {
      const conflict = detectUniqueConflictField(error);
      return res.status(409).json({
        message: conflict === 'email' || conflict === 'login_id' ? `Duplicate ${conflict}.` : 'Duplicate unique field.',
        conflict,
      });
    }

    if (process.env.NODE_ENV !== 'production') {
      return res.status(500).json({
        message: 'Server error while processing signup.',
        detail: error?.message || 'UNKNOWN_ERROR',
      });
    }

    return res.status(500).json({ message: 'Server error while processing signup.' });
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const identifier = String(
      req.body?.identifier ?? req.body?.login_id ?? req.body?.loginId ?? req.body?.id ?? req.body?.userId ?? req.body?.email ?? ''
    ).trim();
    const password = String(req.body?.password || '');

    console.log('[auth][login] start', { identifier, passwordLength: password.length });

    if (!identifier) {
      console.log('[auth][login] validation-failed', { reason: 'missing_identifier' });
      throw createError(400, 'identifier (login_id or email) is required.', 'VALIDATION_ERROR');
    }

    if (!password) {
      console.log('[auth][login] validation-failed', { reason: 'missing_password' });
      throw createError(400, 'password is required.', 'VALIDATION_ERROR');
    }

    console.log('[auth][login] db:findUser:before', { identifier });
    const user = await findUserForLogin(identifier);
    console.log('[auth][login] db:findUser:after', { found: Boolean(user), user_id: user?.user_id ?? null });

    if (!user) {
      console.log('[auth][login] auth-failed', { reason: 'user_not_found', identifier });
      throw createError(401, 'Invalid identifier or password.', 'INVALID_CREDENTIALS');
    }

    console.log('[auth][login] password:verify:before', {
      user_id: user.user_id,
      passwordType: isBcryptHash(user.password) ? 'bcrypt' : 'legacy/plain',
    });
    const passwordResult = await verifyPasswordWithMigration(user, password);
    console.log('[auth][login] password:verify:after', {
      user_id: user.user_id,
      matched: passwordResult.matched,
      strategy: passwordResult.strategy,
    });

    if (!passwordResult.matched) {
      console.log('[auth][login] auth-failed', { reason: 'password_mismatch', user_id: user.user_id });
      throw createError(401, 'Invalid identifier or password.', 'INVALID_CREDENTIALS');
    }

    const status = String(user.status || 'ACTIVE').toUpperCase();
    if (status !== 'ACTIVE') {
      console.log('[auth][login] auth-failed', { reason: 'account_not_active', user_id: user.user_id, status });
      if (status === 'SUSPENDED') {
        throw createError(403, 'Account is suspended.', 'ACCOUNT_SUSPENDED');
      }
      if (status === 'WITHDRAWN') {
        throw createError(403, 'Account is withdrawn.', 'ACCOUNT_WITHDRAWN');
      }
      throw createError(403, 'Account is not active.', 'ACCOUNT_NOT_ACTIVE');
    }

    let freshUser = user;
    const usersColumns = await getUsersColumns();
    if (usersColumns.has('last_login_at') && usersColumns.has('user_id')) {
      const select = buildUserSelectColumns(usersColumns);
      const updated = await db.query(
        `UPDATE users
         SET last_login_at = NOW()
         WHERE user_id = $1
         RETURNING
           ${select.user_id},
           ${select.login_id},
           ${select.email},
           ${select.name},
           ${select.phone},
           ${select.role},
           ${select.status},
           ${select.created_at},
           ${select.last_login_at}`,
        [user.user_id]
      );
      if (updated.rowCount > 0) freshUser = updated.rows[0];
    }

    const safeUser = sanitizeUser(freshUser);
    req.session.user = safeUser;

    return req.session.save((sessionError) => {
      if (sessionError) {
        return next(sessionError);
      }

      console.log('[auth][login] response:success', {
        user_id: safeUser.user_id,
        role: safeUser.role,
        status: safeUser.status,
      });

      return res.json({ user: safeUser });
    });
  } catch (error) {
    const requestIdentifier = String(
      req.body?.identifier ?? req.body?.login_id ?? req.body?.loginId ?? req.body?.id ?? req.body?.userId ?? req.body?.email ?? ''
    ).trim();
    console.error('[auth][login] failed', {
      identifier: requestIdentifier,
      code: error?.code,
      statusCode: error?.statusCode,
      message: error?.message,
    });
    return next(error);
  }
});

router.get('/me', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    if (!req.session?.user) {
      return res.json({ authenticated: false, user: null });
    }

    const freshUser = await findUserForSession(req.session.user);
    const safeUser = sanitizeUser(freshUser || req.session.user);
    req.session.user = safeUser;
    return res.json({ authenticated: true, user: safeUser });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const { cookieName } = getSessionConfig();

    if (!req.session) {
      res.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });
      return res.json({ message: 'Logged out', code: 'OK' });
    }

    req.session.destroy((destroyError) => {
      if (destroyError) {
        return next(destroyError);
      }

      res.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });

      return res.json({ message: 'Logged out', code: 'OK' });
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/withdraw', requireAuth, async (req, res, next) => {
  try {
    const userId = String(req.auth?.user_id || '').trim();
    if (!userId) {
      throw createError(401, 'Unauthorized', 'UNAUTHORIZED');
    }

    const usersColumns = await getUsersColumns();
    if (!usersColumns.has('user_id') || !usersColumns.has('status')) {
      throw createError(500, 'users table does not support withdraw operation.', 'AUTH_SCHEMA_INVALID');
    }

    const withdrawn = await db.query(
      `UPDATE users
       SET status = 'WITHDRAWN'
       WHERE user_id::text = $1
       RETURNING user_id`,
      [userId]
    );

    if (withdrawn.rowCount === 0) {
      throw createError(404, 'Account not found.', 'ACCOUNT_NOT_FOUND');
    }

    const { cookieName } = getSessionConfig();
    req.session.destroy((destroyError) => {
      if (destroyError) {
        return next(destroyError);
      }

      res.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      });

      return res.json({ deleted: true });
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/find-id', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = validateEmail(req.body?.email);
    const usersColumns = await getUsersColumns();
    const loginExpr = usersColumns.has('login_id') ? 'login_id::text' : 'user_id::text';

    const result = await db.query(
      `SELECT ${loginExpr} AS login_id
       FROM users
       WHERE name = $1 AND email = $2
       LIMIT 1`,
      [name, email]
    );

    if (result.rowCount === 0) {
      throw createError(404, 'No account found.', 'ACCOUNT_NOT_FOUND');
    }

    return res.json({ userId: String(result.rows[0].login_id) });
  } catch (error) {
    return next(error);
  }
});

router.post('/find-password', async (req, res, next) => {
  try {
    const login_id = String(req.body?.userId ?? req.body?.login_id ?? req.body?.loginId ?? req.body?.email ?? '').trim();
    const name = String(req.body?.name || '').trim();
    const email = validateEmail(req.body?.email);
    const usersColumns = await getUsersColumns();
    const whereParts = [];
    if (usersColumns.has('login_id')) whereParts.push('login_id::text = $1');
    if (usersColumns.has('user_id')) whereParts.push('user_id::text = $1');
    if (usersColumns.has('email')) whereParts.push('LOWER(email) = LOWER($3)');
    if (whereParts.length === 0) throw createError(500, 'users login key column missing.', 'AUTH_SCHEMA_INVALID');

    const result = await db.query(
      `SELECT 1
       FROM users
       WHERE (${whereParts.join(' OR ')}) AND name = $2 AND email = $3
       LIMIT 1`,
      [login_id, name, email]
    );

    if (result.rowCount === 0) {
      throw createError(404, 'No account found.', 'ACCOUNT_NOT_FOUND');
    }

    return res.json({ temporaryPasswordIssued: true });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
