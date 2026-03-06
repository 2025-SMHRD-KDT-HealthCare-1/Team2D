const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT_DIR = path.join(__dirname, '..', '..');
const SCAN_DIRS = ['BackEnd', 'admin', 'guardian', 'docs'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dev-dist', 'build', '.git']);
const SKIP_FILES = new Set(['package-lock.json']);
const SKIP_RELATIVE_PATHS = new Set([
  path.join('BackEnd', 'scripts', 'db_audit.js'),
  path.join('BackEnd', 'sql', 'migrations', '20260303_remove_absence.sql'),
]);

const EXPECTED_SCHEMA = {
  users: [
    'user_id',
    'login_id',
    'email',
    'password',
    'name',
    'role',
    'status',
    'phone',
    'created_at',
    'last_login_at',
  ],
  subject: [
    'subject_id',
    'name',
    'age',
    'birth_date',
    'gender',
    'phone',
    'webcam_index',
    'webcam_label',
    'created_at',
  ],
  user_subject: ['user_subject_id', 'user_id', 'subject_id', 'role', 'created_at'],
  event_log: ['event_id', 'subject_id', 'event_type', 'risk_level', 'confidence', 'occurred_at', 'meta', 'created_at'],
  analysis_result: ['analysis_id', 'subject_id', 'event_type', 'risk_level', 'severity', 'confidence', 'analyzed_at', 'created_at'],
  notification: [
    'notification_id',
    'subject_id',
    'user_id',
    'alert_type',
    'event_type',
    'title',
    'message',
    'severity',
    'risk_level',
    'is_read',
    'created_at',
  ],
  false_positive_log: ['report_id', 'subject_id', 'reported_by', 'reason', 'note', 'status', 'reported_at', 'created_at'],
};

const LEGACY_TABLE_CANDIDATES = [
  'absence_log',
  'absence_log_mvp',
  'notification_mvp',
  'device',
  'video',
  'env_sensor',
  'env_sensor_log_mvp',
  'medication',
  'heartbeat',
  'v_notifications',
];

function getDbConfig() {
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  };
}

function walkFiles(dirPath, collector) {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, collector);
      continue;
    }
    if (SKIP_FILES.has(entry.name)) continue;
    collector.push(fullPath);
  }
}

function collectProjectFiles() {
  const files = [];
  for (const dirName of SCAN_DIRS) {
    walkFiles(path.join(ROOT_DIR, dirName), files);
  }
  return files.filter((filePath) => {
    if (!/\.(js|cjs|mjs|ts|tsx|sql|md|json)$/i.test(filePath)) return false;
    const relPath = path.relative(ROOT_DIR, filePath);
    return !SKIP_RELATIVE_PATHS.has(relPath);
  });
}

function buildCodeUsage(files) {
  const usage = {
    tables: new Map(),
    columns: new Map(),
  };
  const tableNames = [...Object.keys(EXPECTED_SCHEMA), ...LEGACY_TABLE_CANDIDATES];
  const columnsByTable = new Map(
    Object.entries(EXPECTED_SCHEMA).map(([tableName, columns]) => [tableName, columns])
  );

  for (const tableName of tableNames) {
    usage.tables.set(tableName, []);
    usage.columns.set(tableName, new Map());
    for (const columnName of columnsByTable.get(tableName) || []) {
      usage.columns.get(tableName).set(columnName, []);
    }
  }

  for (const filePath of files) {
    const relPath = path.relative(ROOT_DIR, filePath);
    const content = fs.readFileSync(filePath, 'utf8');

    for (const tableName of tableNames) {
      if (content.includes(tableName)) {
        usage.tables.get(tableName).push(relPath);
      }
      const columns = columnsByTable.get(tableName) || [];
      for (const columnName of columns) {
        if (content.includes(columnName)) {
          usage.columns.get(tableName).get(columnName).push(relPath);
        }
      }
    }
  }

  return usage;
}

function normalizeRows(rows) {
  return rows.map((row) => ({
    table_name: String(row.TABLE_NAME || row.table_name),
    column_name: String(row.COLUMN_NAME || row.column_name),
  }));
}

async function loadLiveSchema(connection) {
  const [rows] = await connection.query(
    `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ?
     ORDER BY TABLE_NAME, ORDINAL_POSITION`,
    [process.env.DB_NAME]
  );

  const schema = new Map();
  for (const row of normalizeRows(rows)) {
    if (!schema.has(row.table_name)) schema.set(row.table_name, []);
    schema.get(row.table_name).push(row.column_name);
  }
  return schema;
}

function formatList(value) {
  if (!value || value.length === 0) return '-';
  return value.join(', ');
}

function printTable(title, rows) {
  console.log(`\n=== ${title} ===`);
  if (!rows.length) {
    console.log('None');
    return;
  }
  console.table(rows);
}

function compareSchema(liveSchema, codeUsage) {
  const codeUsesMissingTables = [];
  const dbHasUnusedTables = [];
  const codeUsesMissingColumns = [];
  const dbHasUnusedColumns = [];
  const schemaDiff = [];

  const liveTableNames = new Set([...liveSchema.keys()]);
  const expectedTableNames = new Set(Object.keys(EXPECTED_SCHEMA));

  for (const tableName of new Set([...expectedTableNames, ...liveTableNames])) {
    const expectedColumns = EXPECTED_SCHEMA[tableName] || [];
    const liveColumns = liveSchema.get(tableName) || [];
    const codeTableRefs = codeUsage.tables.get(tableName) || [];

    if (codeTableRefs.length > 0 && !liveTableNames.has(tableName)) {
      codeUsesMissingTables.push({
        table: tableName,
        referenced_in: formatList([...new Set(codeTableRefs)].slice(0, 8)),
      });
    }

    if (liveTableNames.has(tableName) && (codeTableRefs.length === 0) && expectedTableNames.has(tableName)) {
      dbHasUnusedTables.push({
        table: tableName,
        db_columns: liveColumns.length,
      });
    }

    if (expectedTableNames.has(tableName)) {
      const missingInDb = expectedColumns.filter((column) => !liveColumns.includes(column));
      const extraInDb = liveColumns.filter((column) => !expectedColumns.includes(column));
      if (missingInDb.length || extraInDb.length) {
        schemaDiff.push({
          table: tableName,
          missing_in_db: formatList(missingInDb),
          extra_in_db: formatList(extraInDb),
        });
      }
    }

    const codeColumns = codeUsage.columns.get(tableName) || new Map();
    for (const [columnName, refs] of codeColumns.entries()) {
      if (refs.length > 0 && !liveColumns.includes(columnName)) {
        codeUsesMissingColumns.push({
          table: tableName,
          column: columnName,
          referenced_in: formatList([...new Set(refs)].slice(0, 8)),
        });
      }
    }

    if (expectedTableNames.has(tableName)) {
      for (const liveColumn of liveColumns) {
        const refs = codeColumns.get(liveColumn) || [];
        if (refs.length === 0) {
          dbHasUnusedColumns.push({
            table: tableName,
            column: liveColumn,
          });
        }
      }
    }
  }

  for (const tableName of LEGACY_TABLE_CANDIDATES) {
    const refs = codeUsage.tables.get(tableName) || [];
    if (refs.length > 0) {
      codeUsesMissingTables.push({
        table: tableName,
        referenced_in: formatList([...new Set(refs)].slice(0, 8)),
      });
    }
  }

  return {
    schemaDiff,
    codeUsesMissingTables,
    dbHasUnusedTables,
    codeUsesMissingColumns,
    dbHasUnusedColumns,
  };
}

async function main() {
  const config = getDbConfig();
  if (!config.host || !config.user || !config.password || !config.database) {
    throw new Error('DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME must be set.');
  }

  const files = collectProjectFiles();
  const codeUsage = buildCodeUsage(files);
  const connection = await mysql.createConnection(config);

  try {
    const liveSchema = await loadLiveSchema(connection);
    const results = compareSchema(liveSchema, codeUsage);

    console.log('DB audit target:', `${config.host}:${config.port}/${config.database}`);
    console.log('Scanned files:', files.length);
    console.log('Expected tables:', Object.keys(EXPECTED_SCHEMA).length);
    console.log('Live tables:', liveSchema.size);

    printTable('Expected vs Live Schema Diff', results.schemaDiff);
    printTable('A. Code Uses Tables Missing From DB Or Marked Legacy', results.codeUsesMissingTables);
    printTable('A. Code Uses Columns Missing From DB', results.codeUsesMissingColumns);
    printTable('B. DB Tables Present But Not Referenced In Code (Expected Tables Only)', results.dbHasUnusedTables);
    printTable('B. DB Columns Present But Not Referenced In Code (Expected Tables Only)', results.dbHasUnusedColumns);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('[db_audit] failed');
  console.error(error);
  process.exit(1);
});
