-- PostgreSQL migration for Guardian-only false report creation and Admin-only processing.

ALTER TABLE public.false_positive_log
  ADD COLUMN IF NOT EXISTS reporter_user_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS notification_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS event_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS reason_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS comment TEXT NULL,
  ADD COLUMN IF NOT EXISTS action_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS resolved_by_admin_id BIGINT NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ NULL;

ALTER TABLE public.false_positive_log
  ALTER COLUMN status TYPE VARCHAR(20),
  ALTER COLUMN status SET DEFAULT 'PENDING';

UPDATE public.false_positive_log
SET reporter_user_id = COALESCE(reporter_user_id, reported_by),
    reason_code = COALESCE(reason_code, reason),
    comment = COALESCE(comment, note),
    status = CASE
      WHEN UPPER(COALESCE(status, '')) = 'CONFIRMED' THEN 'RESOLVED'
      WHEN UPPER(COALESCE(status, '')) IN ('PENDING', 'IN_REVIEW', 'RESOLVED', 'REJECTED') THEN UPPER(status)
      ELSE 'PENDING'
    END;
