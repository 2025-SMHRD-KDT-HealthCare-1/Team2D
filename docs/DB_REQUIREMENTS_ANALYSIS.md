# Team4D DB Requirements Analysis

기준일: 2026-03-04

이 문서는 현재 백엔드 코드 기준으로 필요한 데이터 구조와 조회 요구사항을 정리한다. 현재 서비스는 이벤트 감지, 대상자 상태 계산, 알림, 오탐 신고/처리, 관리자 집계를 중심으로 DB를 사용한다.

## 1. 핵심 테이블

현재 코드 기준 핵심 테이블은 다음 7개다.

- `users`
- `subject`
- `user_subject`
- `event_log`
- `analysis_result`
- `notification`
- `false_positive_log`

## 2. 테이블별 역할

### 2.1 `users`

역할:

- 로그인 사용자 계정 저장
- 보호자/관리자 역할 구분
- 계정 상태 관리

주요 컬럼:

- `user_id`
- `login_id`
- `email`
- `password`
- `name`
- `phone`
- `role`
- `status`
- `created_at`
- `last_login_at`

요구사항:

- `login_id`, `email`은 유니크해야 한다.
- `role`은 최소 `GUARDIAN`, `ADMIN`을 지원해야 한다.
- `status`는 최소 `ACTIVE`, `SUSPENDED`, `WITHDRAWN`을 지원해야 한다.

### 2.2 `subject`

역할:

- 모니터링 대상자 기본 정보 저장

주요 컬럼:

- `subject_id`
- `name`
- `age`
- `birth_date`
- `gender`
- `phone`
- `webcam_index`
- `webcam_label`
- `created_at`

요구사항:

- 보호자 앱 대상자 목록/상세 조회를 지원해야 한다.
- 관리자 모니터링 화면에서 대상자 기본 정보를 보여줄 수 있어야 한다.

### 2.3 `user_subject`

역할:

- 사용자와 대상자 연결 관계 저장

주요 컬럼:

- `user_subject_id`
- `user_id`
- `subject_id`
- `role`
- `created_at`

요구사항:

- 한 사용자에 여러 대상자 연결 가능
- 한 대상자에 여러 보호자 연결 가능
- `role`은 최소 `MAIN`, `SUB`를 지원해야 한다.
- 대상자 접근 권한 검증의 기준 테이블이어야 한다.
- 관리자 대상자 모니터링에서 메인 보호자 요약 계산에 사용되어야 한다.

### 2.4 `event_log`

역할:

- 실제 감지 이벤트 저장
- 현재 대상자 상태 계산의 기준 데이터

주요 컬럼:

- `event_id`
- `subject_id`
- `event_type`
- `risk_level`
- `confidence`
- `occurred_at`
- `meta`
- `created_at`
- `ack_at`
- `ack_by`
- `ack_note`

요구사항:

- 현재 지원 이벤트 유형은 `FALL`, `WANDER`, `INACTIVE`
- 대상자별 최신 이벤트 조회가 빨라야 한다.
- 확인 처리(`ack`) 이력을 저장할 수 있어야 한다.
- 대상자 상태 계산 시 최근 이벤트와 TTL 규칙을 적용할 수 있어야 한다.

### 2.5 `analysis_result`

역할:

- 분석 결과 또는 보조 이벤트 소스 저장
- 일부 관리자/상태 조회 fallback에 사용

주요 컬럼(코드에서 유연하게 탐색):

- `analysis_id`
- `subject_id`
- `event_type`
- `risk_level`
- `severity`
- `confidence`
- `analyzed_at`
- `created_at`

요구사항:

- 컬럼명이 일부 달라도 코드에서 유사 컬럼을 탐지해 읽을 수 있게 되어 있다.
- 현재 시스템의 1차 운영 소스는 `event_log`이고, `analysis_result`는 보조/fallback 성격이다.

### 2.6 `notification`

역할:

- 대상자 이벤트 기반 알림 저장
- 보호자 알림 목록/상세/읽음 처리 지원

주요 컬럼:

- `notification_id`
- `subject_id`
- `user_id`
- `alert_type`
- `event_type`
- `title`
- `message`
- `severity`
- `risk_level`
- `is_read`
- `created_at`

요구사항:

- 대상자별 최신 알림 목록 조회가 가능해야 한다.
- 읽음 처리 상태를 저장해야 한다.
- 이벤트와 논리적으로 연결될 수 있어야 한다.

### 2.7 `false_positive_log`

역할:

- 보호자 오탐 신고와 관리자 처리 이력 저장

주요 컬럼:

- `report_id`
- `subject_id`
- `reported_by`
- `reporter_user_id`
- `notification_id`
- `event_id`
- `reason`
- `reason_code`
- `note`
- `comment`
- `status`
- `action_note`
- `resolved_by_admin_id`
- `reported_at`
- `resolved_at`
- `created_at`

요구사항:

- 현재 정규 사용 컬럼은 `reporter_user_id`, `reason_code`, `comment` 쪽이다.
- 과거 호환 컬럼(`reported_by`, `reason`, `note`)도 여전히 함께 존재할 수 있다.
- 상태는 `PENDING`, `IN_REVIEW`, `RESOLVED`, `REJECTED`를 지원해야 한다.
- 관리자 처리자와 처리 시각을 저장해야 한다.

## 3. 관계 구조

```text
users 1 --- N user_subject N --- 1 subject
subject 1 --- N event_log
subject 1 --- N analysis_result
subject 1 --- N notification
subject 1 --- N false_positive_log
event_log 1 --- N false_positive_log (optional logical relation)
notification 1 --- N false_positive_log (optional logical relation)
users 1 --- N false_positive_log (reporter / resolver)
```

## 4. 현재 서비스가 요구하는 주요 조회 시나리오

### 4.1 보호자 대상자 목록

입력:

- `user_id`

필요 데이터:

- 사용자가 연결된 모든 대상자
- 이름, 나이, 성별, 연락처, 웹캠 정보

주요 조인:

- `user_subject` + `subject`

### 4.2 보호자 홈 상태 조회

입력:

- `subject_id`

필요 데이터:

- 최근 이벤트 시각
- 최근 이벤트 유형
- 현재 활성 이벤트
- 확인 여부(`ack_at`)

주요 조회:

- `event_log` 대상자별 최신순 조회

### 4.3 보호자 알림 목록/상세

입력:

- `subject_id`
- `notification_id`

필요 데이터:

- 대상자별 최신 알림
- 읽음 상태
- 이벤트 유형/위험도/발생 시각

주요 조회:

- `notification`
- 필요 시 `event_log` fallback

### 4.4 오탐 신고 조회

입력:

- `subject_id`
- 선택적으로 `notification_id`, `event_id`

필요 데이터:

- 동일 대상자 기준 신고 목록
- 상태, 코멘트, 관리자 메모

주요 조회:

- `false_positive_log`

### 4.5 관리자 대상자 모니터링

입력:

- 전체 대상자 목록

필요 데이터:

- 대상자 기본 정보
- 보호자 수
- 메인 보호자 존재 여부
- 메인 보호자 이름/연락처
- 보호자 연결 이상 상태

주요 조인:

- `subject`
- `user_subject`
- `users`

### 4.6 관리자 이벤트 이력/통계/우선순위

필요 데이터:

- 최근 이벤트 목록
- 기간별 이벤트 집계
- 대상자별 가장 최근 이벤트 기반 위험 점수

주요 소스:

- 1순위 `event_log`
- fallback `notification`
- fallback `analysis_result`

## 5. 권장 인덱스

현재 요구사항 기준으로 아래 인덱스가 중요하다.

- `users(login_id)`
- `users(email)`
- `user_subject(user_id, subject_id)`
- `user_subject(subject_id, role)`
- `event_log(subject_id, occurred_at DESC)`
- `event_log(event_type, occurred_at DESC)`
- `notification(subject_id, created_at DESC)`
- `notification(notification_id)`
- `false_positive_log(subject_id, created_at DESC)`
- `false_positive_log(notification_id)`
- `false_positive_log(event_id)`
- `false_positive_log(status, created_at DESC)`

## 6. 데이터 규칙

- 전화번호는 숫자 중심 형식 검증이 필요하다.
- 대상자 접근은 반드시 `user_subject` 연결 여부를 기준으로 검증해야 한다.
- 오탐 신고는 `notification_id` 또는 `event_id` 둘 중 하나가 필요하다.
- 동일 대상자/동일 이벤트 또는 동일 알림 기준 중복 오탐은 차단되어야 한다.
- 이벤트 확인 처리 컬럼이 없으면 현재 상태 확인 기능이 정상 동작하지 않는다.

## 7. 현재 구현 기준 주의사항

### 7.1 DB 방언 불일치

현재 백엔드 쿼리는 `public.` 스키마와 PostgreSQL 문법을 전제로 작성되어 있다. 반면 [`schema.sql`](/c:/Users/smhrd/Desktop/Team4D/BackEnd/sql/schema.sql)은 `AUTO_INCREMENT`, `ENUM` 등 MySQL 스타일 표현이 남아 있다.

즉, 현재 문서상 논리 구조는 유효하지만 실제 운영 스키마 반영 시에는 방언을 하나로 정리해야 한다.

### 7.2 유연 스키마 대응 코드 존재

현재 코드 일부는 컬럼명 차이를 흡수하기 위해 런타임에 컬럼 존재 여부를 검사한다.

- `analysis_result`
- `notification`
- `false_positive_log`
- `event_log`의 ack 관련 컬럼

이 구조는 하위 호환에는 유리하지만, 운영 스키마가 안정되면 고정 스키마로 정리하는 편이 유지보수에 더 낫다.

## 8. 결론

현재 DB 요구사항의 핵심은 다음 세 가지다.

- `user_subject`를 기준으로 한 대상자 접근 제어
- `event_log`를 기준으로 한 현재 상태/실시간 처리
- `false_positive_log`를 기준으로 한 오탐 신고 및 관리자 운영 처리

이 세 축이 현재 서비스의 보호자 앱과 관리자 웹 기능을 직접 지탱한다.
