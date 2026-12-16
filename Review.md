# AIFFEL Campus Agent Code Review Templete
- 개발자 : 최요셉
- 리뷰어 : 김명하

# ART(Agent Review Template)
[O]  **1. 원하는 기능이 의도한 대로 동작하나요?**
- PRD.md에 적은 기능을 로컬(SQLite) 모드로 직접 실행해서 확인했습니다. (Node v25, `STORAGE=sqlite`, 2026-12-16)
  - 할 일 추가·완료 표시·마감일 수정·삭제(CRUD) 모두 정상 동작
  - 서버를 껐다 켠 뒤에도 할 일·반복 일정 체크가 그대로 남아 있음
  - 지난 마감일의 미완료 할 일은 OVERDUE 칸에 빨간색으로 표시됨
  - 주간 보기(월~일), 오늘 칸 자동 펼침, SOMEDAY(날짜 없음) 칸 정상
  - 반복 일정: 오늘 체크 가능, 미래 날짜(`오늘까지만 체크할 수 있습니다.`)와 등록 전 날짜(`반복 일정을 등록하기 전 날짜입니다.`)는 거부됨
- Supabase 모드(로그인·RLS)는 리뷰어 쪽 Supabase 프로젝트가 없어 직접 실행하지 못했고, README의 확인 기록(새로고침 후 유지, Table Editor의 user_id, `scripts/rls-check.mjs` 8개 항목 통과)으로 대신 확인했습니다.

| 재시작 후 주간 보기 | 지난 할 일(OVERDUE) 빨간색 |
|---|---|
| ![재시작 후 주간 보기](Review_fig/01_week_after_restart.jpg) | ![OVERDUE 빨간색](Review_fig/02_overdue_red.jpg) |

| SOMEDAY · 반복 일정 | 입력 검증(1자 입력) |
|---|---|
| ![SOMEDAY와 반복 일정](Review_fig/04_someday_routine.jpg) | ![검증 오류 메시지](Review_fig/03_validation_error.png) |

[O]  **2. 보안 검토를 수행했나요?**
- 민감 정보 하드코딩: 코드와 Git 기록 전체에서 키·토큰 패턴(`sb_secret_`, `sb_publishable_…`, JWT)을 검색했는데 나오지 않았습니다. 키는 `.env`에만 두고 `.gitignore`로 제외했으며, `.env.example`에는 자리표시 값만 있습니다.
- RLS를 건너뛰는 secret(service_role) 키를 넣으면 서버가 시작을 거부하는 안전장치가 있습니다 (`server.js:28`).
- 입력값 검증: 화면뿐 아니라 백엔드에서도 다시 검사합니다. API로 직접 보내 확인한 결과입니다.

```
POST {"title":"a"}                          → 400 할 일은 2자 이상 입력해 주세요.
POST {"title":"   "}                        → 400 할 일은 2자 이상 입력해 주세요.
POST {"due_date":"2026-02-30"}              → 400 마감일은 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.
PATCH {"done":"yes"}                        → 400 done은 true/false여야 합니다.
PATCH /api/todos/abc                        → 404 할 일을 찾을 수 없습니다.
POST /api/routines {"days":"0000000"}       → 400 요일을 하루 이상 골라 주세요.
```

- SQL 주입: 모든 SQL이 `?` 자리표를 쓰는 파라미터화 쿼리입니다 (`db.js:39-55`). DB에도 CHECK 제약을 걸어 두 겹으로 막습니다.
- XSS: 화면은 `innerHTML` 대신 `textContent`로 글자를 넣습니다. `<img src=x onerror=alert(1)>`를 제목으로 저장해 봤더니 실행되지 않고 글자 그대로 보였습니다.

![XSS 시도가 글자로 표시됨](Review_fig/05_xss_as_text.jpg)

- 로그인 토큰은 JavaScript가 읽을 수 없는 httpOnly 쿠키에 담고, 가입·로그인·토큰 갱신은 직접 만들지 않고 Supabase Auth에 맡겼습니다.
- 외부 의존성: `express`, `@supabase/supabase-js` 두 개뿐이고 `npm audit` 결과 취약점 0개입니다. SQLite는 Node 내장 `node:sqlite`를 써서 네이티브 빌드 패키지가 없습니다.

[△]  **3. 에러가 난 부분을 디버깅하여 "문제를 해결한 기록"을 남겼나요?**
- README의 "확인 기록"에 무엇을 어떻게 확인했는지(재시작 후 유지, RLS 계정 A·B 비교, `rls-check.mjs` 실행 결과)가 날짜와 캡처로 잘 남아 있습니다. RLS를 앱 API와 DB 직접 접근 양쪽에서 시험한 스크립트는 새로운 시도로 볼 만합니다.
- 다만 에이전트가 만든 코드에서 어떤 오류가 났고 어떻게 고쳤는지는 문서와 커밋 기록(4개)에서 찾지 못했습니다. 확인 결과(성공)는 있지만 그 과정의 시행착오는 기록되지 않았습니다.

# 참고 링크 및 코드 개선

## 1.리뷰 시 참고한 링크가 있다면 링크와 간략한 설명을 첨부합니다.
- [Express 5 API — app.listen()](https://expressjs.com/en/5x/api.html#app.listen) : Express 5부터 서버를 여는 데 실패하면(포트 사용 중 등) 그 오류가 listen 콜백의 첫 번째 인자로 전달됩니다. 개선 제안 1의 근거입니다.
- [Express — Error Handling](https://expressjs.com/en/guide/error-handling.html) : 오류 처리 미들웨어에서 `err.status`로 응답 코드를 정하는 방법을 설명합니다. 개선 제안 2의 근거입니다.
- [Node.js — Test runner (node:test)](https://nodejs.org/api/test.html) : 추가 패키지 없이 Node만으로 테스트를 작성·실행하는 내장 기능입니다. 개선 제안 3의 근거입니다.

## 2.리뷰를 통해 개선을 제안할 부분이 있다면 내용과 간략한 설명을 첨부합니다.

### 제안 1. 포트가 이미 쓰이고 있을 때 "실행 중"으로 잘못 안내됨 (`server.js:332`)
3000번 포트를 다른 프로그램이 쓰고 있을 때 `npm start`를 실행하면, 서버가 실제로는 뜨지 않았는데도 `Todo 앱 실행 중: http://localhost:3000` 이 출력되고 프로그램이 정상 종료(exit 0)됩니다. 브라우저로 그 주소를 열면 다른 프로그램이 응답해서 원인을 찾기 어렵습니다.

```
$ PORT=3100 node server.js      # 3100번에 이미 서버가 떠 있는 상태
Todo 앱 실행 중: http://localhost:3100  (저장 위치: sqlite)
exit=0
```

Express 5에서는 listen 실패가 콜백의 첫 인자로 오기 때문에, 그 값을 확인하면 됩니다.

```js
app.listen(PORT, (err) => {
  if (err) {
    console.error(`서버를 열지 못했습니다: ${err.message} (다른 프로그램이 ${PORT}번 포트를 쓰고 있다면 .env의 PORT를 바꿔 주세요)`);
    process.exit(1);
  }
  console.log(`Todo 앱 실행 중: http://localhost:${PORT}  (저장 위치: ${STORAGE})`);
});
```

### 제안 2. 깨진 JSON 요청에 500 응답 + 내부 오류 메시지 노출 (`server.js:327-330`)
요청 본문이 올바른 JSON이 아니면 사용자 잘못이므로 400이 맞지만, 지금은 500(서버 오류)으로 응답하고 JSON 파서의 영어 오류 문구를 그대로 돌려줍니다. 같은 경로로 Supabase 오류 메시지(`Supabase 오류: ...`)도 화면에 그대로 전달됩니다. 내부 정보 노출을 줄이고 상태 코드를 정확히 하려면, `express.json()`이 붙여 주는 `err.status`를 쓰고 500일 때는 일반 문구만 보내는 방법을 제안합니다.

```
POST /api/todos  본문: {bad
→ 500 {"error":"Expected property name or '}' in JSON at position 1 (line 1 column 2)"}
```

```js
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: status < 500 ? '요청 형식이 올바르지 않습니다.' : '서버 오류가 발생했습니다.',
  });
});
```

### 제안 3. 확인 과정을 자동 테스트로 남기기 (`package.json`의 `"test"`)
지금은 `npm test`가 자리만 있고, 기능 확인은 화면과 `rls-check.mjs`로 사람이 직접 합니다. 이번 리뷰에서 API로 시험한 검증 항목을 Node 내장 `node:test`로 묶어 두면, 에이전트에게 코드를 고치게 한 뒤 `npm test` 한 번으로 이전 기능이 깨지지 않았는지 확인할 수 있습니다. 추가 패키지는 필요 없습니다. 아래 예시는 현재 코드로 실행해 3개 모두 통과하는 것을 확인했습니다 (`DB_FILE=':memory:'`라서 `todo.db`를 건드리지 않음).

```js
// test/api.test.mjs  →  package.json: "test": "node --test"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const PORT = 3999;
const URL = `http://localhost:${PORT}/api/todos`;
let server;

before(async () => {
  server = spawn('node', ['server.js'], {
    env: { ...process.env, STORAGE: 'sqlite', DB_FILE: ':memory:', PORT },
  });
  await once(server.stdout, 'data'); // "Todo 앱 실행 중" 출력을 기다림
});
after(() => server.kill());

const post = (body) =>
  fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('제목이 1자면 400', async () => {
  assert.equal((await post({ title: 'a' })).status, 400);
});
test('없는 날짜(2월 30일)는 400', async () => {
  assert.equal((await post({ title: '할 일', due_date: '2026-02-30' })).status, 400);
});
test('올바른 할 일은 201', async () => {
  assert.equal((await post({ title: '할 일', due_date: '2026-12-16' })).status, 201);
});
```

### 제안 4. "문제 → 원인 → 해결" 기록 남기기 (README)
README의 확인 기록은 결과(성공)가 날짜·캡처와 함께 잘 정리돼 있습니다. 여기에 에이전트와 작업하면서 막혔던 부분을 짧게 덧붙이면, ART 3번 항목도 채워지고 같은 문제를 겪는 사람에게도 도움이 됩니다. 커밋을 기능 단위로 더 잘게 나누면 그 과정이 Git 기록에도 자연스럽게 남습니다.

```
### 문제 해결 기록
| 문제 | 원인 | 해결 |
|---|---|---|
| (예) 다른 계정의 할 일이 보임 | RLS 정책 누락 | schema.sql에 user_id = auth.uid() 정책 추가 |
```

### 참고사항. 배포하면 서버와 브라우저의 "오늘"이 달라질 수 있음 (`server.js:258-262`)
지금처럼 내 컴퓨터에서 실행하면 문제가 없지만, 나중에 배포할 때 알아 두면 좋은 점입니다. 반복 일정 체크는 서버 시계로, 화면의 "오늘" 칸은 브라우저 시계로 판단합니다. 클라우드 서버는 보통 UTC 기준이라 한국 시간 0시~9시 사이에는 서버가 아직 어제라고 생각해서, 화면의 오늘 칸 체크가 거부됩니다. 서버만 다른 시간대로 띄워서 재현해 봤습니다.

```
브라우저(한국) 오늘: 2026-12-16 11:34
서버(하와이) 오늘:   2026-12-15 16:34
PUT /api/routines/1/checks/2026-12-16 → 400 오늘까지만 체크할 수 있습니다.
(반복 일정의 start_date도 서버 기준 2026-12-15로 저장됨)
```

브라우저가 자기 "오늘" 날짜를 요청에 함께 보내고 서버는 그 값을 기준으로 판단하거나, 사용자 시간대를 설정으로 저장하는 방법이 있습니다.

# 총평

### 배울 점
- **디자인 레퍼런스를 먼저 정하고 모바일까지 고려한 점이 가장 인상 깊었습니다.** 레퍼런스 사진을 에이전트에게 주고 원하는 디자인을 구체적으로 전달했고, 결과물도 휴대폰 너비에 맞춘 레이아웃, 마우스 hover가 없는 터치 기기에서는 날짜 수정·삭제 버튼이 항상 보이도록 한 처리(`@media (hover: none)`, `style.css:244`), 다크 모드까지 갖춰 모바일 앱처럼 쓸 수 있습니다. 에이전트에게 말로 길게 설명하는 대신 사진으로 기준을 주는 방법은 저도 써 보고 싶습니다.

  <img src="Review_fig/06_mobile_view.jpg" alt="모바일(375px) 화면" width="300">

- **로그인 토큰을 httpOnly 쿠키에 보관한 점이 인상 깊었습니다.** `localStorage`에 두면 XSS가 한 번만 나도 토큰을 통째로 빼앗길 수 있는데, httpOnly 쿠키는 JavaScript로 읽을 수 없어 토큰 탈취를 막아 줍니다. 쿠키 방식에서 생기는 CSRF 위험은 `sameSite: 'lax'`와 JSON 전용 API로 막았고, 화면은 `textContent`로 그려 XSS 자체도 막아서 세 가지가 서로 빈틈을 메우는 구조입니다. 나중에 HTTPS로 배포한다면 `secure: true`만 켜 주면 될 것 같습니다.

- **DB를 바꿔 끼울 수 있는 설계.** `db.js`(SQLite)와 `db-supabase.js`(Supabase)의 함수 모양을 똑같이 맞춰서, `server.js`를 거의 고치지 않고 로컬에서 클라우드로 옮겼습니다. PRD의 "1단계 로컬 → 2단계 Supabase" 계획이 코드 구조에 그대로 드러납니다.
- **실수를 막는 안전장치.** RLS를 건너뛰는 secret 키를 넣으면 서버가 아예 시작을 거부하고, 입력 검증도 화면·서버·DB CHECK 제약의 세 겹으로 되어 있습니다. 에이전트가 만든 코드라도 사람이 놓치기 쉬운 부분까지 챙겼습니다.
- **RLS를 직접 증명한 점.** "자기 할 일만 보인다"를 말로 끝내지 않고, `rls-check.mjs`로 앱 API와 DB 직접 접근 양쪽에서 8가지 항목을 시험해 결과를 남겼습니다.
- **문서화.** PRD, DB_SCHEMA(ER 다이어그램), README의 실행 방법과 확인 기록이 잘 갖춰져 있어서, 리뷰어도 README만 보고 바로 실행할 수 있었습니다.

### 함께 고민해 볼 점
- 오류 상황(포트 충돌, 깨진 JSON)에서의 안내를 조금만 다듬으면 완성도가 더 올라갈 것 같습니다.
- 지금 사람이 직접 하고 있는 확인을 `npm test`와 "문제 → 원인 → 해결" 기록으로 남기면, 에이전트와 함께 일한 과정 자체가 자산이 될 것 같습니다.

### 한 줄 소감
레퍼런스 사진과 PRD로 에이전트에게 기준을 분명히 주고, 보안과 검증은 직접 확인하는 방식이 인상 깊었습니다. 다음 프로젝트에서 저도 써 보겠습니다.
