const db = require('../db/pool');
const adminService = require('../services/adminService');

async function insertProbeSubject(client) {
  const colsResult = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'subject'`
  );
  const cols = new Set(colsResult.rows.map((row) => String(row.column_name)));
  const name = `summary-probe-${Date.now()}`;

  if (cols.has('birth_date')) {
    const inserted = await client.query(
      `INSERT INTO public.subject (name, birth_date, gender, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING subject_id`,
      [name, '1950-01-01', 'F']
    );
    return Number(inserted.rows[0].subject_id);
  }

  if (cols.has('age')) {
    const inserted = await client.query(
      `INSERT INTO public.subject (name, age, gender, created_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING subject_id`,
      [name, 76, 'F']
    );
    return Number(inserted.rows[0].subject_id);
  }

  const inserted = await client.query(
    `INSERT INTO public.subject (name, gender, created_at)
     VALUES ($1, $2, NOW())
     RETURNING subject_id`,
    [name, 'F']
  );
  return Number(inserted.rows[0].subject_id);
}

async function main() {
  const client = await db.pool.connect();
  let subjectId = null;
  try {
    await client.query('BEGIN');
    subjectId = await insertProbeSubject(client);
    await client.query('COMMIT');

    const [countResult, summary] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS count FROM public.subject'),
      adminService.getDashboardSummary(),
    ]);

    const actual = Number(countResult.rows[0]?.count || 0);
    const api = Number(summary?.totalSubjects || 0);
    if (actual !== api) {
      throw new Error(`Mismatch: public.subject count=${actual}, summary.totalSubjects=${api}`);
    }

    console.log(`[verifyAdminSummary] OK totalSubjects=${api}`);
  } catch (error) {
    if (subjectId === null) {
      await client.query('ROLLBACK');
    }
    console.error('[verifyAdminSummary] FAILED', error?.message || error);
    process.exitCode = 1;
  } finally {
    if (subjectId !== null) {
      try {
        await db.query('DELETE FROM public.subject WHERE subject_id = $1', [subjectId]);
      } catch (cleanupError) {
        console.error('[verifyAdminSummary] cleanup failed', cleanupError?.message || cleanupError);
        process.exitCode = 1;
      }
    }
    client.release();
    await db.pool.end();
  }
}

void main();
