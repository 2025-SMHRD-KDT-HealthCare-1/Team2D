# Team4D Database Structure

현재 프로젝트의 핵심 테이블은 아래 7개입니다.

- `users`
- `subject`
- `user_subject`
- `event_log`
- `analysis_result`
- `notification`
- `false_positive_log`

이벤트 타입은 아래 3개만 사용합니다.

- `FALL`
- `WANDER`
- `INACTIVE`

## 관계

```text
users 1 --- N user_subject N --- 1 subject
subject 1 --- N event_log
subject 1 --- N analysis_result
subject 1 --- N notification
subject 1 --- N false_positive_log
```

## false_positive_log

오탐 신고는 Guardian 생성, Admin 처리 정책에 맞춰 아래 컬럼을 기준으로 사용합니다.

- `report_id`
- `subject_id`
- `reporter_user_id`
- `notification_id`
- `event_id`
- `reason_code`
- `comment`
- `status`
- `action_note`
- `resolved_by_admin_id`
- `reported_at`
- `resolved_at`
- `created_at`

레거시 호환을 위해 `reported_by`, `reason`, `note`가 남아 있을 수 있지만, 애플리케이션 레벨에서는 위 canonical 컬럼 집합으로 매핑해 사용합니다.
