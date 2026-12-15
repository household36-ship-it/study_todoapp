# 데이터가 남는 Todo 앱

새로고침하거나 컴퓨터를 껐다 켜도 할 일이 사라지지 않는 개인용 Todo 앱입니다.
월~일 주간 보기로 할 일과 매일 하는 반복 일정을 한 화면에서 관리합니다.
처음에는 내 컴퓨터의 SQLite에 저장하고, 이어서 클라우드 DB인 Supabase로 저장 위치를 바꿨습니다.

- 기획: [PRD.md](PRD.md)
- DB 구조: [DB_SCHEMA.md](DB_SCHEMA.md)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 할 일 CRUD | 추가 · 목록 보기 · 완료 표시/해제 · 마감일 수정 · 삭제 |
| 마감일 표시 | 마감일이 지난 미완료 할 일은 빨간색 |
| 주간 보기 | 월~일 요일 칸을 눌러 그날 할 일을 보고 바로 입력, 주 이동·날짜 이동 |
| 반복 일정 | "독서 10분"처럼 매번 하는 일을 요일을 골라 등록, 체크는 그날에만 적용 |
| 로그인 (Supabase) | Supabase Auth로 로그인, 계정마다 자기 할 일만 보임 (RLS) |

## 화면

| 로컬(SQLite) | Supabase |
|---|---|
| ![로컬 주간 보기](screenshots/local-week.png) | ![Supabase 로그인 후](screenshots/supabase-week.png) |

## 구조

```
화면(public/)  →  백엔드(server.js, Express)  →  DB
                     │                            ├─ SQLite: todo.db        (db.js)
                     │                            └─ Supabase: Postgres+RLS (db-supabase.js)
                     └─ 입력 검증, 로그인(Supabase Auth)
```

- 화면은 백엔드 API(`/api/...`)에만 요청하고, DB에는 직접 접근하지 않습니다.
- 저장 위치는 `.env`의 `STORAGE` 값(`sqlite` / `supabase`)으로 고릅니다.

## 실행 방법

1. 의존성 설치
   ```
   npm install
   ```
2. 설정 파일 만들기: `.env.example`을 복사해 `.env`로 저장합니다.
   - 로컬로 실행: `STORAGE=sqlite` (Supabase 값 필요 없음)
   - Supabase로 실행: `STORAGE=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` 입력
3. (Supabase만) 대시보드 SQL Editor에서 [supabase/schema.sql](supabase/schema.sql) 실행
4. 서버 실행 후 브라우저에서 http://localhost:3000 열기
   ```
   npm start
   ```
   ※ `public/index.html`을 파일로 직접 열면 동작하지 않습니다.

## 보안에서 지킨 것

| 조건 | 구현 |
|---|---|
| SQL 주입 방지 | 모든 SQL을 파라미터화 쿼리(`?`)로 작성 |
| 검증은 백엔드에서 다시 | 제목 2~200자, 날짜 형식, 반복 일정 요일을 서버에서도 검사 |
| 접속 키는 코드 밖에 | 키는 `.env`(Git 제외)에 두고 백엔드에서만 사용 |
| secret 키 사용 금지 | RLS를 건너뛰는 secret(service_role) 키를 넣으면 서버가 시작하지 않음 |
| 인증은 검증된 도구로 | 가입·로그인·토큰 갱신은 Supabase Auth, 토큰은 httpOnly 쿠키에 보관 |
| 자기 데이터만 접근 | 세 표 모두 RLS 정책 `user_id = auth.uid()` |

## 확인 기록

### 로컬(SQLite)
할 일 추가·완료·삭제 후 서버를 껐다 켜도 할 일이 남아 있음을 확인 (2026-12-15)
![서버 재시작 후 상태 확인](screenshots/server.png)

### Supabase
로그인 후 할 일을 추가하고 새로고침·서버 재시작 뒤에도 남아 있으며, Table Editor의 todos 표에 user_id와 함께 저장된 것을 확인

| 새로고침 후 | Table Editor |
|---|---|
| ![새로고침 후 상태 확인](screenshots/reset.png) | ![supabase 상태 확인](screenshots/supabase-reset.png) |

### RLS (계정 A·B)
B로 로그인하면 A의 할 일이 보이지 않음을 화면에서 확인
![각 유저 로그인 화면 비교](screenshots/user.png)

`node scripts/rls-check.mjs` 실행 결과 (2026-12-15):

```
✅ [앱] B의 목록에 A의 할 일이 보이지 않음 (B의 할 일 0개)
✅ [앱] B가 A의 할 일 완료 표시 시도 → HTTP 404 (찾을 수 없음)
✅ [앱] B가 A의 할 일 삭제 시도 → HTTP 404 (찾을 수 없음)
✅ [DB 직접] B가 A의 할 일 조회 → 0행 반환
✅ [DB 직접] B가 A의 할 일 제목 수정 → 0행 바뀜
✅ [DB 직접] B가 A의 할 일 삭제 → 0행 지워짐
✅ [DB 직접] B가 A의 user_id로 할 일 추가 → 거부됨 (RLS 정책 위반)
✅ [앱] A로 다시 확인 → 할 일 #1가 그대로 남아 있음 (제목·완료 상태 변화 없음)

=== 결과: 통과 — 다른 계정의 할 일은 조회·수정·삭제되지 않습니다 ===
```
![ps 실행](screenshots/rls-check.png)

## 사용한 도구 (모두 무료)

Node.js(내장 SQLite) · Express · Supabase(Postgres, Auth, RLS) · Supabase Free 요금제
