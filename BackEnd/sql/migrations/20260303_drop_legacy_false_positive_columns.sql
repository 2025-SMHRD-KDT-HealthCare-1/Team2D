-- Apply with:
--   mysql -h <HOST> -P <PORT> -u <USER> -p <DATABASE> < BackEnd/sql/migrations/20260303_drop_legacy_false_positive_columns.sql
--
-- This migration aligns false_positive_log with the canonical schema used by the app.

ALTER TABLE false_positive_log
  DROP COLUMN analysis_id,
  DROP COLUMN alert_id,
  DROP COLUMN created_by;
