# Auth API Contract (Front <-> Back)

## Base

- API Base URL: `http://localhost:3000`
- Session strategy: cookie-based session
- Front client option: `withCredentials: true`

## Endpoints

| API | Method | Request Body | Success Response | Notes |
|---|---|---|---|---|
| `/api/auth/signup` | `POST` | `{ login_id, email, password, name, phone, role? }` | `201 { user_id, login_id, email, name, phone, role, status, created_at }` | `role` omitted 시 `GUARDIAN` |
| `/api/auth/login` | `POST` | `{ login_id, password }` (`loginId`, `userId`도 호환) | `200 { user: { user_id, login_id, email, name, role, status, created_at, last_login_at } }` | session cookie issued |
| `/api/auth/me` | `GET` | none | `200 { authenticated, user }` | `Cache-Control: no-store` |
| `/api/auth/logout` | `POST` | none | `200 { message, code }` | clears session cookie |

## Error Shape

```json
{
  "message": "human readable message",
  "code": "ERROR_CODE",
  "fieldErrors": {
    "login_id": "optional"
  }
}
```

## Frontend Rules

- 로그인은 `login_id` + `password` 조합을 기본으로 사용한다.
- 레거시 호환 입력(`loginId`, `userId`)은 가능하지만 신규 코드는 `login_id`로 통일한다.
- `withCredentials: true`를 유지한다.
- `/api/auth/me` 요청은 캐시 방지 헤더를 유지한다.

## Backend Rules

- `/api/auth/login`은 `login_id | loginId | userId`를 허용한다.
- 계정 상태(`users.status`)가 `ACTIVE`가 아니면 보호 라우트에서 `403 ACCOUNT_NOT_ACTIVE`를 반환한다.
- `/api/auth/me`는 `no-store` 응답이어야 한다.

## DB Notes (users)

실행 기준으로 `users` 테이블에는 아래 컬럼이 사실상 필요하다.

- `user_id`
- `login_id` (UNIQUE)
- `email` (UNIQUE)
- `password`
- `name`
- `phone`
- `role`
- `status` (`ACTIVE`, `SUSPENDED`, `WITHDRAWN` 등)
- `created_at`, `last_login_at`

`BackEnd/sql/schema.sql` 기본 정의와 인증 라우트(`BackEnd/routes/auth.js`) 요구사항 사이에 차이가 있을 수 있으므로, 운영 스키마는 라우트 기준으로 맞춘다.
