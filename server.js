// 백엔드: 화면(public/)을 내보내고, /api 요청을 받아 DB를 읽고 쓴다.
// 화면은 DB에 직접 접근하지 않고 이 API에만 요청한다.
// 저장 위치는 .env의 STORAGE로 고른다: sqlite(로컬 todo.db) | supabase(클라우드 + 로그인 + RLS)
import path from 'node:path';
import express from 'express';

// .env 읽기 (Node 내장 기능, 파일이 없으면 건너뜀)
try {
  process.loadEnvFile();
} catch {
  /* .env 없음 → 기본값 사용 */
}

const STORAGE = (process.env.STORAGE || 'sqlite').trim().toLowerCase();
const PORT = Number(process.env.PORT) || 3000; // Render는 PORT를 정해 준다
const HOST = process.env.HOST || '0.0.0.0'; // 컨테이너 밖에서 들어오는 요청도 받기
const SUPABASE_URL = process.env.SUPABASE_URL?.trim();
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();

if (!['sqlite', 'supabase'].includes(STORAGE)) {
  console.error(`.env의 STORAGE는 sqlite 또는 supabase여야 합니다. (지금 값: ${STORAGE})`);
  process.exit(1);
}
if (STORAGE === 'supabase') {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error('.env에 SUPABASE_URL과 SUPABASE_PUBLISHABLE_KEY를 넣어 주세요. (STORAGE=sqlite로 바꾸면 로컬 DB로 실행됩니다)');
    process.exit(1);
  }
  // 안전장치: RLS를 건너뛰는 secret/service_role 키는 쓰지 않는다
  if (SUPABASE_KEY.startsWith('sb_secret_') || /service_role/.test(atobSafe(SUPABASE_KEY.split('.')[1]))) {
    console.error('secret(service_role) 키는 RLS를 건너뜁니다. Publishable(anon) 키를 넣어 주세요.');
    process.exit(1);
  }
}

function atobSafe(s) {
  try {
    return Buffer.from(s || '', 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

const store = STORAGE === 'supabase' ? await import('./db-supabase.js') : await import('./db.js');
const { createClient } = STORAGE === 'supabase' ? await import('@supabase/supabase-js') : {};

const app = express();
app.set('trust proxy', 1); // Render는 앞단 프록시가 HTTPS를 처리한다 → req.secure가 맞게 나오도록
app.use(express.json());
// 화면 파일: 실행 위치와 상관없이 이 파일 옆의 public/을 내보낸다
app.use(express.static(path.join(import.meta.dirname, 'public')));

// ================= 로그인 (Supabase 모드에서만) =================
// 로그인 상태(토큰)는 JavaScript가 읽지 못하는 httpOnly 쿠키에 담는다 (노트북 IV장 2절 선택 읽기).
// 토큰 발급·검증·갱신은 직접 만들지 않고 Supabase Auth에 맡긴다.

const ACCESS = 'sb_access';
const REFRESH = 'sb_refresh';
// HTTPS(배포)에서는 secure 쿠키, http://localhost에서는 secure 없이
const cookieOpts = (res) => ({ httpOnly: true, sameSite: 'lax', secure: res.req.secure, path: '/' });

const authClient = () =>
  createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// 로그인한 사용자의 토큰을 실은 클라이언트 → Supabase가 이 사용자 기준으로 RLS를 적용한다
const userClient = (accessToken) =>
  createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });

function readCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function saveSession(res, session) {
  res.cookie(ACCESS, session.access_token, { ...cookieOpts(res), maxAge: 7 * 24 * 3600 * 1000 });
  res.cookie(REFRESH, session.refresh_token, { ...cookieOpts(res), maxAge: 30 * 24 * 3600 * 1000 });
}

function clearSession(res) {
  res.clearCookie(ACCESS, cookieOpts(res));
  res.clearCookie(REFRESH, cookieOpts(res));
}

// 쿠키의 토큰을 Supabase에 확인받고, 만료됐으면 refresh 토큰으로 갱신한다
async function currentUser(req, res) {
  const { [ACCESS]: access, [REFRESH]: refresh } = readCookies(req);
  if (!access && !refresh) return null;
  const auth = authClient().auth;
  if (access) {
    const { data, error } = await auth.getUser(access);
    if (!error && data.user) return { user: data.user, accessToken: access };
  }
  if (refresh) {
    const { data, error } = await auth.refreshSession({ refresh_token: refresh });
    if (!error && data.session) {
      saveSession(res, data.session);
      return { user: data.user, accessToken: data.session.access_token };
    }
  }
  clearSession(res);
  return null;
}

function checkCredentials(body) {
  const { email, password } = body ?? {};
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { error: '이메일 형식을 확인해 주세요.' };
  }
  if (typeof password !== 'string' || password.length < 6) {
    return { error: '비밀번호는 6자 이상이어야 합니다.' };
  }
  return { email: email.trim(), password };
}

// 화면이 처음 열릴 때: 저장 위치와 로그인 상태
app.get('/api/auth/me', async (req, res) => {
  if (STORAGE !== 'supabase') return res.json({ storage: STORAGE, authRequired: false, user: null });
  const session = await currentUser(req, res);
  res.json({ storage: STORAGE, authRequired: true, user: session ? { email: session.user.email } : null });
});

app.post('/api/auth/signup', async (req, res) => {
  if (STORAGE !== 'supabase') return res.status(400).json({ error: '로컬(sqlite) 모드에는 로그인이 없습니다.' });
  const cred = checkCredentials(req.body);
  if (cred.error) return res.status(400).json({ error: cred.error });
  const { data, error } = await authClient().auth.signUp({ email: cred.email, password: cred.password });
  if (error) return res.status(400).json({ error: `회원가입 실패: ${error.message}` });
  if (!data.session) {
    return res.status(202).json({
      message: '가입 확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요. (테스트 중이면 대시보드에서 Confirm email을 끄세요)',
    });
  }
  saveSession(res, data.session);
  res.status(201).json({ user: { email: data.user.email } });
});

app.post('/api/auth/login', async (req, res) => {
  if (STORAGE !== 'supabase') return res.status(400).json({ error: '로컬(sqlite) 모드에는 로그인이 없습니다.' });
  const cred = checkCredentials(req.body);
  if (cred.error) return res.status(400).json({ error: cred.error });
  const { data, error } = await authClient().auth.signInWithPassword({ email: cred.email, password: cred.password });
  if (error) return res.status(401).json({ error: `로그인 실패: ${error.message}` });
  saveSession(res, data.session);
  res.json({ user: { email: data.user.email } });
});

app.post('/api/auth/logout', async (req, res) => {
  const { [ACCESS]: access } = readCookies(req);
  if (STORAGE === 'supabase' && access) {
    await userClient(access).auth.signOut().catch(() => {}); // 서버 쪽 세션도 끝내기 (실패해도 쿠키는 지움)
  }
  clearSession(res);
  res.status(204).end();
});

// /api/todos, /api/routines 앞에서: Supabase 모드면 로그인 확인 후 그 사용자의 클라이언트를 붙인다
async function requireUser(req, res, next) {
  if (STORAGE !== 'supabase') {
    req.ctx = {};
    return next();
  }
  const session = await currentUser(req, res);
  if (!session) return res.status(401).json({ error: '로그인이 필요합니다.' });
  req.ctx = { client: userClient(session.accessToken) };
  next();
}
app.use('/api/todos', requireUser);
app.use('/api/routines', requireUser);

// ================= 검증: 화면에서도 검사하지만 최종 판단은 백엔드가 한다 (PRD 5번) =================
function checkTitle(title, label = '할 일') {
  if (typeof title !== 'string') return `${label}을 입력해 주세요.`;
  const t = title.trim();
  if (t.length < 2) return `${label}은 2자 이상 입력해 주세요.`;
  if (t.length > 200) return `${label}은 200자 이하로 입력해 주세요.`;
  return null;
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// 마감일: 비어 있으면 null, 값이 있으면 YYYY-MM-DD 형식이어야 한다
function parseDue(value) {
  if (value === undefined || value === null || value === '') return { value: null };
  if (!isValidDate(value)) return { error: '마감일은 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.' };
  return { value };
}

// id 확인 + 내 할 일인지 확인 (Supabase에서는 RLS 때문에 다른 사람의 할 일은 "없음"으로 보인다)
async function findTodo(req, res) {
  const id = Number(req.params.id);
  const todo = Number.isInteger(id) && id > 0 ? await store.getTodo(req.ctx, id) : null;
  if (!todo) {
    res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
    return null;
  }
  return todo;
}

// ================= 할 일 (CRUD) =================

// Read: 전체 목록, 또는 ?date=YYYY-MM-DD 로 그 날짜의 할 일만
app.get('/api/todos', async (req, res) => {
  const { date } = req.query;
  if (date !== undefined && !isValidDate(date)) {
    return res.status(400).json({ error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });
  }
  res.json(await store.listTodos(req.ctx, date));
});

// Create
app.post('/api/todos', async (req, res) => {
  const { title, due_date } = req.body ?? {};
  const titleError = checkTitle(title);
  if (titleError) return res.status(400).json({ error: titleError });
  const due = parseDue(due_date);
  if (due.error) return res.status(400).json({ error: due.error });
  res.status(201).json(await store.createTodo(req.ctx, title.trim(), due.value));
});

// Update: 완료 표시/해제, 마감일 수정
app.patch('/api/todos/:id', async (req, res) => {
  const todo = await findTodo(req, res);
  if (!todo) return;
  const body = req.body ?? {};
  const changes = {};
  if ('done' in body) {
    if (typeof body.done !== 'boolean') return res.status(400).json({ error: 'done은 true/false여야 합니다.' });
    changes.done = body.done;
  }
  if ('due_date' in body) {
    const due = parseDue(body.due_date);
    if (due.error) return res.status(400).json({ error: due.error });
    changes.dueDate = due.value;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: '바꿀 내용(done 또는 due_date)이 없습니다.' });
  }
  res.json(await store.updateTodo(req.ctx, todo.id, changes));
});

// Delete
app.delete('/api/todos/:id', async (req, res) => {
  const todo = await findTodo(req, res);
  if (!todo) return;
  await store.deleteTodo(req.ctx, todo.id);
  res.status(204).end();
});

// ================= 반복 일정 =================

// 내 컴퓨터(서버) 기준 오늘 날짜
function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 날짜의 요일 → days 문자열의 자리 (월=0 … 일=6)
const dayIndex = (ymd) => (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7;

async function findRoutine(req, res) {
  const id = Number(req.params.id);
  const routine = Number.isInteger(id) && id > 0 ? await store.getRoutine(req.ctx, id) : null;
  if (!routine) {
    res.status(404).json({ error: '반복 일정을 찾을 수 없습니다.' });
    return null;
  }
  return routine;
}

// Read: 반복 일정 전체 + 기간(from~to) 안의 체크 기록
app.get('/api/routines', async (req, res) => {
  const { from, to } = req.query;
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return res.status(400).json({ error: 'from, to는 YYYY-MM-DD 형식이고 from ≤ to여야 합니다.' });
  }
  const [routines, checks] = await Promise.all([
    store.listRoutines(req.ctx),
    store.listChecks(req.ctx, from, to),
  ]);
  res.json({ routines, checks });
});

// Create: 제목 + 요일(월~일 7자리, 최소 하루)
app.post('/api/routines', async (req, res) => {
  const { title, days } = req.body ?? {};
  const titleError = checkTitle(title, '반복 일정');
  if (titleError) return res.status(400).json({ error: titleError });
  if (typeof days !== 'string' || !/^[01]{7}$/.test(days) || days === '0000000') {
    return res.status(400).json({ error: '요일을 하루 이상 골라 주세요.' });
  }
  res.status(201).json(await store.createRoutine(req.ctx, title.trim(), days, localToday()));
});

// Delete: 반복 일정과 그 체크 기록
app.delete('/api/routines/:id', async (req, res) => {
  const routine = await findRoutine(req, res);
  if (!routine) return;
  await store.deleteRoutine(req.ctx, routine.id);
  res.status(204).end();
});

// 그날 체크(PUT) / 체크 해제(DELETE)
function handleCheck(done) {
  return async (req, res) => {
    const routine = await findRoutine(req, res);
    if (!routine) return;
    const { date } = req.params;
    if (!isValidDate(date)) return res.status(400).json({ error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });
    if (date > localToday()) return res.status(400).json({ error: '오늘까지만 체크할 수 있습니다.' });
    if (date < routine.start_date) return res.status(400).json({ error: '반복 일정을 등록하기 전 날짜입니다.' });
    if (routine.days[dayIndex(date)] !== '1') return res.status(400).json({ error: '이 반복 일정을 하는 요일이 아닙니다.' });
    await store.setCheck(req.ctx, routine.id, date, done);
    res.status(204).end();
  };
}
app.put('/api/routines/:id/checks/:date', handleCheck(true));
app.delete('/api/routines/:id/checks/:date', handleCheck(false));

// 처리 중 오류 → JSON으로 응답 (Express 5는 async 오류도 여기로 보낸다)
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '서버 오류가 발생했습니다.' });
});

app.listen(PORT, HOST, () => {
  console.log(`Todo 앱 실행 중: ${HOST}:${PORT}  (내 컴퓨터에서는 http://localhost:${PORT}, 저장 위치: ${STORAGE})`);
});
