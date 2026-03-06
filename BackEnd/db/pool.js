const rawPool = require('../config/db');

const primaryKeyCache = new Map();

function normalizeRowKeys(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return row;
  }

  const next = { ...row };
  for (const [key, value] of Object.entries(row)) {
    const lower = key.toLowerCase();
    if (!(lower in next)) {
      next[lower] = value;
    }
  }
  return next;
}

function normalizeRows(rows) {
  return Array.isArray(rows) ? rows.map(normalizeRowKeys) : [];
}

function normalizeResult(rows, fields) {
  const safeRows = normalizeRows(rows);
  const rowCount = Array.isArray(rows)
    ? safeRows.length
    : rows && typeof rows === 'object'
      ? Number(rows.affectedRows ?? rows.insertId ?? 0)
      : 0;
  return {
    rows: safeRows,
    rowCount,
    fields,
  };
}

function rewriteDateComparisons(sql) {
  return sql
    .replace(/([a-zA-Z0-9_`.()]+)\s*::date\s*=\s*NOW\(\)\s*::date/gi, 'DATE($1) = CURDATE()')
    .replace(/([a-zA-Z0-9_`.()]+)\s*=\s*NOW\(\)\s*::date/gi, 'DATE($1) = CURDATE()')
    .replace(/NOW\(\)\s*::date/gi, 'CURDATE()');
}

function rewritePgSpecific(sql) {
  return rewriteDateComparisons(sql)
    .replace(/\bpublic\./gi, '')
    .replace(/\bTIMESTAMPTZ\b/gi, 'DATETIME')
    .replace(/\bGENERATED ALWAYS AS IDENTITY\b/gi, 'AUTO_INCREMENT')
    .replace(/\bNULLS LAST\b/gi, '')
    .replace(/\bTRUE\b/gi, 'TRUE')
    .replace(/\bFALSE\b/gi, 'FALSE')
    .replace(/AS\s+"([^"]+)"/g, 'AS `$1`')
    .replace(/"([^"]+)"/g, '`$1`')
    .replace(/::[a-zA-Z_][a-zA-Z0-9_]*/g, '')
    .replace(/EXTRACT\(YEAR FROM age\(current_date,\s*([^)]+)\)\)/gi, 'TIMESTAMPDIFF(YEAR, $1, CURDATE())')
    .replace(/table_schema\s*=\s*'public'/gi, 'table_schema = DATABASE()');
}

function convertPlaceholders(sql, params = []) {
  const ordered = [];
  const nextSql = sql.replace(/\$(\d+)/g, (_match, rawIndex) => {
    const index = Number(rawIndex) - 1;
    ordered.push(params[index]);
    return '?';
  });
  return { sql: nextSql, params: ordered };
}

async function getPrimaryKey(connection, tableName) {
  if (primaryKeyCache.has(tableName)) {
    return primaryKeyCache.get(tableName);
  }

  const [rows] = await connection.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = ?
       AND column_key = 'PRI'
     ORDER BY ordinal_position
     LIMIT 1`,
    [tableName]
  );

  const primaryKey = rows[0]?.column_name || rows[0]?.COLUMN_NAME || null;
  primaryKeyCache.set(tableName, primaryKey);
  return primaryKey;
}

function maybeRewriteCreateIndex(sql) {
  return sql.replace(/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS/gi, 'CREATE INDEX');
}

function splitReturning(sql) {
  const match = sql.match(/^\s*(INSERT|UPDATE|DELETE)\b[\s\S]*?\bRETURNING\b\s+([\s\S]+)$/i);
  if (!match) {
    return null;
  }

  const idx = sql.toUpperCase().lastIndexOf('RETURNING');
  return {
    statement: match[1].toUpperCase(),
    baseSql: sql.slice(0, idx).trim(),
    returningSql: sql.slice(idx + 'RETURNING'.length).trim(),
  };
}

function extractTableName(statement, sql) {
  if (statement === 'INSERT') {
    return sql.match(/INSERT\s+INTO\s+([a-zA-Z0-9_`]+)/i)?.[1]?.replace(/`/g, '') || null;
  }
  if (statement === 'UPDATE') {
    return sql.match(/UPDATE\s+([a-zA-Z0-9_`]+)/i)?.[1]?.replace(/`/g, '') || null;
  }
  if (statement === 'DELETE') {
    return sql.match(/DELETE\s+FROM\s+([a-zA-Z0-9_`]+)/i)?.[1]?.replace(/`/g, '') || null;
  }
  return null;
}

function extractWhereClause(sql) {
  const upper = sql.toUpperCase();
  const whereIndex = upper.indexOf(' WHERE ');
  if (whereIndex === -1) {
    return '';
  }
  return sql.slice(whereIndex);
}

async function queryCore(connection, sql, params = []) {
  const trimmed = String(sql || '').trim();
  if (!trimmed) {
    return normalizeResult([], []);
  }

  if (/^BEGIN$/i.test(trimmed)) {
    await connection.beginTransaction();
    return normalizeResult([], []);
  }
  if (/^COMMIT$/i.test(trimmed)) {
    await connection.commit();
    return normalizeResult([], []);
  }
  if (/^ROLLBACK$/i.test(trimmed)) {
    await connection.rollback();
    return normalizeResult([], []);
  }

  const rewritten = maybeRewriteCreateIndex(rewritePgSpecific(trimmed));
  const returning = splitReturning(rewritten);

  if (returning) {
    return executeReturning(connection, returning, params);
  }

  const { sql: finalSql, params: finalParams } = convertPlaceholders(rewritten, params);

  try {
    const [rows, fields] = await connection.query(finalSql, finalParams);
    return normalizeResult(rows, fields);
  } catch (error) {
    if (finalSql.startsWith('CREATE INDEX ') && (error?.code === 'ER_DUP_KEYNAME' || error?.errno === 1061)) {
      return normalizeResult([], []);
    }
    throw error;
  }
}

async function executeReturning(connection, returning, params) {
  const tableName = extractTableName(returning.statement, returning.baseSql);
  const primaryKey = tableName ? await getPrimaryKey(connection, tableName) : null;

  if (returning.statement === 'DELETE') {
    const whereClause = extractWhereClause(returning.baseSql);
    const beforeSelect = `SELECT ${returning.returningSql} FROM ${tableName}${whereClause}`;
    const before = await queryCore(connection, beforeSelect, params);
    if (before.rowCount === 0) {
      const { sql: deleteSql, params: deleteParams } = convertPlaceholders(returning.baseSql, params);
      await connection.query(deleteSql, deleteParams);
      return normalizeResult([], []);
    }
    const { sql: deleteSql, params: deleteParams } = convertPlaceholders(returning.baseSql, params);
    await connection.query(deleteSql, deleteParams);
    return before;
  }

  const { sql: baseSql, params: baseParams } = convertPlaceholders(returning.baseSql, params);
  const [result] = await connection.query(baseSql, baseParams);

  if (returning.statement === 'INSERT') {
    if (!primaryKey) {
      return normalizeResult([], []);
    }

    const insertedId = result?.insertId;
    if (!insertedId) {
      return normalizeResult([], []);
    }

    const selectSql = `SELECT ${returning.returningSql} FROM ${tableName} WHERE ${primaryKey} = ? LIMIT 1`;
    const [rows, fields] = await connection.query(selectSql, [insertedId]);
    return normalizeResult(rows, fields);
  }

  if (returning.statement === 'UPDATE') {
    if (!result?.affectedRows) {
      return normalizeResult([], []);
    }

    const whereClause = extractWhereClause(returning.baseSql);
    const selectSql = `SELECT ${returning.returningSql} FROM ${tableName}${whereClause}`;
    const { sql: finalSelect, params: selectParams } = convertPlaceholders(selectSql, params);
    const [rows, fields] = await connection.query(finalSelect, selectParams);
    return normalizeResult(rows, fields);
  }

  return normalizeResult([], []);
}

function wrapConnection(connection) {
  return {
    query(sql, params) {
      return queryCore(connection, sql, params);
    },
    release() {
      connection.release();
    },
    async end() {
      connection.release();
    },
  };
}

const pool = {
  async query(sql, params) {
    const connection = await rawPool.getConnection();
    try {
      return await queryCore(connection, sql, params);
    } finally {
      connection.release();
    }
  },
  async connect() {
    const connection = await rawPool.getConnection();
    return wrapConnection(connection);
  },
  async end() {
    await rawPool.end();
  },
};

async function query(sql, params) {
  return pool.query(sql, params);
}

async function checkDbConnection() {
  const connection = await rawPool.getConnection();
  try {
    const [rows] = await connection.query('SELECT 1 AS ok');
    return normalizeRowKeys(rows[0]) || { ok: 1 };
  } finally {
    connection.release();
  }
}

module.exports = {
  pool,
  query,
  checkDbConnection,
};
