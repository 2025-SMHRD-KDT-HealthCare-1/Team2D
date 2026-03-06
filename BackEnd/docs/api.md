# API Reference

Base URL: `/api`

## Error Format

```json
{
  "message": "...",
  "code": "..."
}
```

## Supported Event Types

- `FALL`
- `WANDER`
- `INACTIVE`

## Auth

- `POST /auth/signup`
- `POST /auth/login`
- `GET /auth/me`
- `POST /auth/logout`

## Subjects

- `POST /subjects`
- `GET /subjects`
- `GET /subjects/:subjectId`
- `DELETE /subjects/:subjectId`

## Events

- `GET /events?subject_id=10&limit=50`
- `POST /events`

Example:

```json
{
  "subject_id": 10,
  "event_type": "FALL",
  "risk_level": "HIGH",
  "confidence": 0.98,
  "occurred_at": "2026-02-20T09:00:00Z",
  "meta": { "source": "webcam-worker" }
}
```

## Notifications

- `GET /notifications?subject_id=10`
- `PATCH /notifications/:id/read`

## False Reports Policy

- `POST /false-reports`
  - Guardian only
  - Requires `subject_id`
  - Requires `notification_id` or `event_id`
- `GET /false-reports?subject_id=10`
  - Guardian: only linked subject
  - Admin: can read a specific subject scope if needed
- `GET /false-positives`
  - Admin only
  - Supports `status=PENDING|IN_REVIEW|RESOLVED|REJECTED`
- `PATCH /false-reports/:fpId/resolve`
  - Admin only
  - Supports `status=IN_REVIEW|RESOLVED|REJECTED`
  - Optional `action_note`

### Guardian Create Example

```json
{
  "subject_id": 10,
  "notification_id": 55,
  "event_id": 101,
  "reason_code": "NORMAL_ACTIVITY",
  "comment": "실제 낙상이 아니라 몸을 숙인 동작입니다."
}
```

### Admin Resolve Example

```json
{
  "status": "RESOLVED",
  "action_note": "영상 확인 후 오탐으로 처리"
}
```

## Admin Targets

- `GET /admin/targets`
- Admin only

Response item example:

```json
{
  "subjectId": 1,
  "name": "홍길동",
  "age": 79,
  "gender": "F",
  "createdAt": "2026-03-03T08:00:00.000Z",
  "guardian_summary": {
    "guardian_count": 2,
    "has_main_guardian": true,
    "main_guardian": {
      "user_id": 10,
      "name": "보호자A",
      "phone": "01012345678"
    },
    "status_label": "OK"
  }
}
```
