require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');
const { pool } = require('../db/pool');

function splitStatements(sql) {
  return String(sql || '')
    .split(/;\s*\r?\n/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function run() {
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8');
  const seedSql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'seed.sql'), 'utf8');
  const statements = [...splitStatements(schemaSql), ...splitStatements(seedSql)];

  try {
    await pool.query('BEGIN');
    for (const statement of statements) {
      await pool.query(statement);
    }
    await pool.query('COMMIT');
    console.log('[db:init] schema and seed applied successfully');
  } catch (error) {
    await pool.query('ROLLBACK');
    console.error('[db:init] failed', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

run();
