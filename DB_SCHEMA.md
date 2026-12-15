# DB 구조

## 1단계: 로컬 SQLite (`todo.db`)

```mermaid
erDiagram
  ROUTINES ||--o{ ROUTINE_CHECKS : "checked on"
  TODOS {
    INTEGER id PK "자동 증가"
    TEXT title "NOT NULL, 2~200자"
    TEXT due_date "YYYY-MM-DD, 비워도 됨"
    INTEGER done "0 또는 1, 기본값 0"
    TEXT created_at "기본값 현재 시각"
  }
  ROUTINES {
    INTEGER id PK "자동 증가"
    TEXT title "NOT NULL, 2~200자"
    TEXT days "월~일 7자리, 예: 1010100"
    TEXT start_date "등록한 날"
    TEXT created_at "기본값 현재 시각"
  }
  ROUTINE_CHECKS {
    INTEGER routine_id PK "FK → routines.id"
    TEXT date PK "그날 했음"
  }
```

### `todos` — 할 일

| 열 | 형식 | 규칙 | 쓰이는 기능 |
|---|---|---|---|
| `id` | INTEGER | 기본 키, 자동 증가 | 할 일 하나를 가리킴 (수정·삭제) |
| `title` | TEXT | NOT NULL, 2~200자 | 할 일 추가 |
| `due_date` | TEXT | `YYYY-MM-DD` 또는 NULL | 마감일 표시, 날짜 수정, 요일 칸 배치, 지난 할 일 빨간색 |
| `done` | INTEGER | 0(미완료) / 1(완료), 기본값 0 | 완료 표시 / 해제 |
| `created_at` | TEXT | 기본값 현재 시각 | 목록 정렬 |

### `routines` — 반복 일정

| 열 | 형식 | 규칙 | 쓰이는 기능 |
|---|---|---|---|
| `id` | INTEGER | 기본 키, 자동 증가 | 반복 일정 하나를 가리킴 (삭제·체크) |
| `title` | TEXT | NOT NULL, 2~200자 | 반복 일정 추가 |
| `days` | TEXT | 월~일 7자리의 0/1, 최소 하루 (`1111111` 매일, `1010100` 월·수·금) | 해당 요일 칸에만 나타남 |
| `start_date` | TEXT | 등록한 날 (`YYYY-MM-DD`) | 등록 전 날짜 칸에는 나타나지 않음 |
| `created_at` | TEXT | 기본값 현재 시각 | 기록용 |

### `routine_checks` — 반복 일정을 그날 했다는 기록

| 열 | 형식 | 규칙 |
|---|---|---|
| `routine_id` | INTEGER | `routines.id`를 가리킴. 반복 일정을 지우면 함께 지워짐 (ON DELETE CASCADE) |
| `date` | TEXT | `YYYY-MM-DD`. (`routine_id`, `date`) 짝이 기본 키라서 같은 날 두 번 기록되지 않음 |

- 관계: 반복 일정 1개에 체크 기록 여러 개 → **1:N**
- 반복 일정을 날마다 할 일로 복사해 넣지 않습니다. 일정은 `routines`에 한 번만 적고, 한 날만 `routine_checks`에 남깁니다 (같은 정보를 여러 곳에 적지 않기).
- "오늘 할 일", "지난 할 일"은 따로 저장하지 않고 `due_date`를 오늘 날짜와 비교해서 계산합니다.

## 2단계: Supabase (Postgres)로 바꿀 때

```mermaid
erDiagram
  AUTH_USERS ||--o{ TODOS : owns
  AUTH_USERS ||--o{ ROUTINES : owns
  ROUTINES ||--o{ ROUTINE_CHECKS : "checked on"
  AUTH_USERS {
    uuid id PK "Supabase Auth가 관리"
    text email
  }
  TODOS {
    bigint id PK
    uuid user_id FK "할 일의 주인"
    text title
    date due_date
    boolean done
    timestamptz created_at
  }
  ROUTINES {
    bigint id PK
    uuid user_id FK "반복 일정의 주인"
    text title
    text days
    date start_date
    timestamptz created_at
  }
  ROUTINE_CHECKS {
    bigint routine_id PK
    date date PK
    uuid user_id FK "체크한 사람"
  }
```

- 세 표 모두 `user_id` 열이 추가됩니다. 회원 1명이 할 일·반복 일정을 여러 개 가지는 **1:N 관계**입니다.
- 회원 표(`auth.users`)는 직접 만들지 않고 Supabase Auth가 만들고 관리합니다(비밀번호 해시 포함).
- RLS 정책: 세 표 모두 `user_id = auth.uid()`인 행만 조회·추가·수정·삭제할 수 있습니다.
