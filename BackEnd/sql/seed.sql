INSERT INTO users (login_id, email, password, name, role, status, phone)
VALUES
  ('guardian01', 'guardian@example.com', '11111111', 'Guardian User', 'GUARDIAN', 'ACTIVE', '01011112222'),
  ('admin01', 'admin@example.com', '11111111', 'Admin User', 'ADMIN', 'ACTIVE', '01012345678')
ON DUPLICATE KEY UPDATE
  email = VALUES(email),
  password = VALUES(password),
  name = VALUES(name),
  role = VALUES(role),
  status = VALUES(status),
  phone = VALUES(phone);

INSERT INTO subject (name, age, birth_date, gender, phone, webcam_index, webcam_label)
VALUES
  ('Kim Subject', 78, '1948-04-12', 'F', '01022223333', 0, '거실 웹캠'),
  ('Lee Subject', 81, '1945-07-22', 'M', '01033334444', 1, '침실 웹캠');

INSERT INTO user_subject (user_id, subject_id, role)
SELECT u.user_id, s.subject_id, link.role
FROM (
  SELECT 'guardian01' AS login_id, 'Kim Subject' AS subject_name, 'MAIN' AS role
  UNION ALL
  SELECT 'guardian01', 'Lee Subject', 'SUB'
  UNION ALL
  SELECT 'admin01', 'Kim Subject', 'SUB'
  UNION ALL
  SELECT 'admin01', 'Lee Subject', 'SUB'
) link
JOIN users u ON u.login_id = link.login_id
JOIN subject s ON s.name = link.subject_name
ON DUPLICATE KEY UPDATE
  role = VALUES(role);

INSERT INTO event_log (subject_id, event_type, risk_level, confidence, occurred_at, meta)
SELECT s.subject_id, event_rows.event_type, event_rows.risk_level, event_rows.confidence, event_rows.occurred_at, event_rows.meta
FROM (
  SELECT 'Kim Subject' AS subject_name, 'FALL' AS event_type, 'HIGH' AS risk_level, 0.96 AS confidence, DATE_SUB(NOW(), INTERVAL 10 MINUTE) AS occurred_at, JSON_OBJECT('source', 'seed', 'label', '낙상') AS meta
  UNION ALL
  SELECT 'Lee Subject', 'WANDER', 'MEDIUM', 0.72, DATE_SUB(NOW(), INTERVAL 40 MINUTE), JSON_OBJECT('source', 'seed', 'label', '배회')
  UNION ALL
  SELECT 'Kim Subject', 'INACTIVE', 'LOW', 0.61, DATE_SUB(NOW(), INTERVAL 90 MINUTE), JSON_OBJECT('source', 'seed', 'label', '무활동')
) event_rows
JOIN subject s ON s.name = event_rows.subject_name;

INSERT INTO analysis_result (subject_id, event_type, risk_level, severity, confidence, analyzed_at)
SELECT s.subject_id, event_type, risk_level, risk_level, confidence, occurred_at
FROM event_log el
JOIN subject s ON s.subject_id = el.subject_id
WHERE el.created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY);

INSERT INTO notification (subject_id, user_id, alert_type, event_type, title, message, severity, risk_level, is_read)
SELECT
  el.subject_id,
  us.user_id,
  el.event_type,
  el.event_type,
  CASE el.event_type
    WHEN 'FALL' THEN '낙상 감지'
    WHEN 'WANDER' THEN '배회 감지'
    ELSE '무활동 감지'
  END,
  CONCAT('대상자 ', s.name, '에게 ', CASE el.event_type WHEN 'FALL' THEN '낙상' WHEN 'WANDER' THEN '배회' ELSE '무활동' END, ' 이벤트가 발생했습니다.'),
  el.risk_level,
  el.risk_level,
  0
FROM event_log el
JOIN subject s ON s.subject_id = el.subject_id
JOIN user_subject us ON us.subject_id = el.subject_id
WHERE el.created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY);
