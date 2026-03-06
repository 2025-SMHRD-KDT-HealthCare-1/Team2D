CREATE TABLE IF NOT EXISTS users (
  user_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  login_id VARCHAR(50) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  name VARCHAR(100) NOT NULL,
  role ENUM('GUARDIAN', 'ADMIN') NOT NULL,
  status ENUM('ACTIVE', 'SUSPENDED', 'WITHDRAWN') NOT NULL DEFAULT 'ACTIVE',
  phone VARCHAR(20) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME NULL
);

CREATE TABLE IF NOT EXISTS subject (
  subject_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  age INT NULL,
  birth_date DATE NULL,
  gender ENUM('M', 'F', 'U') NOT NULL DEFAULT 'U',
  phone VARCHAR(20) NULL,
  webcam_index INT NULL,
  webcam_label VARCHAR(100) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_subject (
  user_subject_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT NOT NULL,
  subject_id BIGINT NOT NULL,
  role ENUM('MAIN', 'SUB') NOT NULL DEFAULT 'MAIN',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_subject (user_id, subject_id),
  CONSTRAINT fk_user_subject_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_user_subject_subject FOREIGN KEY (subject_id) REFERENCES subject(subject_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS event_log (
  event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  subject_id BIGINT NOT NULL,
  event_type ENUM('FALL', 'WANDER', 'INACTIVE') NOT NULL,
  risk_level ENUM('HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'LOW',
  confidence DECIMAL(5, 2) NULL,
  occurred_at DATETIME NOT NULL,
  meta JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_event_log_subject FOREIGN KEY (subject_id) REFERENCES subject(subject_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS analysis_result (
  analysis_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  subject_id BIGINT NULL,
  event_type VARCHAR(50) NULL,
  risk_level VARCHAR(20) NULL,
  severity VARCHAR(20) NULL,
  confidence DECIMAL(5, 2) NULL,
  analyzed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_analysis_subject FOREIGN KEY (subject_id) REFERENCES subject(subject_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notification (
  notification_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  subject_id BIGINT NULL,
  user_id BIGINT NULL,
  alert_type VARCHAR(50) NULL,
  event_type VARCHAR(50) NULL,
  title TEXT NOT NULL,
  message TEXT NULL,
  severity ENUM('HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'LOW',
  risk_level VARCHAR(20) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_subject FOREIGN KEY (subject_id) REFERENCES subject(subject_id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS false_positive_log (
  report_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  subject_id BIGINT NULL,
  reported_by BIGINT NULL,
  reporter_user_id BIGINT NULL,
  notification_id BIGINT NULL,
  event_id BIGINT NULL,
  reason TEXT NULL,
  reason_code TEXT NULL,
  note TEXT NULL,
  comment TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  action_note TEXT NULL,
  resolved_by_admin_id BIGINT NULL,
  reported_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_false_positive_subject FOREIGN KEY (subject_id) REFERENCES subject(subject_id) ON DELETE CASCADE,
  CONSTRAINT fk_false_positive_user FOREIGN KEY (reported_by) REFERENCES users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_false_positive_reporter_user FOREIGN KEY (reporter_user_id) REFERENCES users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_false_positive_notification FOREIGN KEY (notification_id) REFERENCES notification(notification_id) ON DELETE SET NULL,
  CONSTRAINT fk_false_positive_event FOREIGN KEY (event_id) REFERENCES event_log(event_id) ON DELETE SET NULL,
  CONSTRAINT fk_false_positive_resolver FOREIGN KEY (resolved_by_admin_id) REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE INDEX idx_user_subject_user ON user_subject(user_id);
CREATE INDEX idx_user_subject_subject ON user_subject(subject_id);
CREATE INDEX idx_event_log_subject_occurred ON event_log(subject_id, occurred_at DESC);
CREATE INDEX idx_analysis_subject_analyzed ON analysis_result(subject_id, analyzed_at DESC);
CREATE INDEX idx_notification_subject_created ON notification(subject_id, created_at DESC);
CREATE INDEX idx_false_positive_subject_reported ON false_positive_log(subject_id, reported_at DESC);
