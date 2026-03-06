require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { pool } = require('../db/pool');

const ADMIN_SEED = {
  user_id: 'admin',
  login_id: 'admin',
  email: 'admin@team5d.local',
  password: '11111111',
  name: 'Team5D Admin',
  role: 'ADMIN',
  status: 'ACTIVE',
  phone: '01012345678',
};

async function getUsersColumnMeta() {
  const result = await pool.query(
    `SELECT
       column_name,
       is_identity,
       identity_generation,
       is_generated
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'users'`
  );

  const meta = new Map();
  for (const row of result.rows) {
    meta.set(String(row.column_name), {
      isIdentity: String(row.is_identity || '').toUpperCase() === 'YES',
      identityGeneration: String(row.identity_generation || '').toUpperCase(),
      isGenerated: String(row.is_generated || '').toUpperCase() === 'ALWAYS',
    });
  }
  return meta;
}

function isWritable(metaMap, column) {
  const meta = metaMap.get(column);
  if (!meta) return false;
  if (meta.isGenerated) return false;
  if (meta.isIdentity && meta.identityGeneration === 'ALWAYS') return false;
  return true;
}

async function seedAdmin() {
  const columnMeta = await getUsersColumnMeta();
  const has = (name) => columnMeta.has(name);
  const canWrite = (name) => isWritable(columnMeta, name);

  const existing = await pool.query(
    `SELECT *
     FROM users
     WHERE ${has('login_id') ? 'LOWER(login_id) = LOWER($1)' : 'FALSE'}
        OR ${has('email') ? 'LOWER(email) = LOWER($2)' : 'FALSE'}
     LIMIT 1`,
    [ADMIN_SEED.login_id, ADMIN_SEED.email]
  );

  const writable = [];
  const params = [];
  const add = (key, value) => {
    if (!canWrite(key)) return;
    writable.push(key);
    params.push(value);
  };

  add('user_id', ADMIN_SEED.user_id);
  add('login_id', ADMIN_SEED.login_id);
  add('email', ADMIN_SEED.email);
  add('password', ADMIN_SEED.password);
  add('name', ADMIN_SEED.name);
  add('role', ADMIN_SEED.role);
  add('status', ADMIN_SEED.status);
  add('phone', ADMIN_SEED.phone);

  if (writable.length === 0) {
    throw new Error('users table has no writable columns for admin seed');
  }

  if (existing.rowCount > 0) {
    const setSql = writable.map((col, i) => `${col} = $${i + 1}`).join(', ');
    const existingRow = existing.rows[0];
    const whereKey = has('user_id') && existingRow.user_id ? 'user_id' : has('login_id') ? 'login_id' : 'email';
    params.push(existingRow[whereKey]);
    await pool.query(
      `UPDATE users
       SET ${setSql}
       WHERE ${whereKey} = $${params.length}`,
      params
    );
  } else {
    const valueSql = writable.map((_, i) => `$${i + 1}`).join(', ');
    await pool.query(
      `INSERT INTO users (${writable.join(', ')})
       VALUES (${valueSql})`,
      params
    );
  }

  const verify = await pool.query(
    `SELECT
       ${has('user_id') ? 'user_id' : 'NULL::text AS user_id'},
       ${has('login_id') ? 'login_id' : 'NULL::text AS login_id'},
       ${has('email') ? 'email' : 'NULL::text AS email'},
       ${has('role') ? 'role' : 'NULL::text AS role'},
       ${has('status') ? 'status' : 'NULL::text AS status'}
     FROM users
     WHERE ${has('login_id') ? 'LOWER(login_id) = LOWER($1)' : 'LOWER(email) = LOWER($1)'}
     LIMIT 1`,
    [ADMIN_SEED.login_id]
  );

  console.log('[seed:admin] done', verify.rows[0]);
}

seedAdmin()
  .catch((error) => {
    console.error('[seed:admin] failed', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
