-- Apply:
--   mysql -h <HOST> -P <PORT> -u <USER> -p <DATABASE> < BackEnd/sql/migrations/20260303_remove_absence.sql
-- Purpose:
--   1. Keep only FALL, WANDER, INACTIVE in event_log.event_type
--   2. Drop absence tables because absence is no longer supported

ALTER TABLE event_log
  MODIFY COLUMN event_type ENUM('FALL', 'WANDER', 'INACTIVE') NOT NULL;

DROP TABLE IF EXISTS absence_log;
DROP TABLE IF EXISTS absence_log_mvp;
