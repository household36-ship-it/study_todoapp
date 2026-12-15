// 화면 코드: 백엔드 API(/api/todos)에만 요청한다. DB에 직접 접근하지 않는다.
// 한 화면에 월~일 7개 요일 칸을 보여 주고, 요일을 누르면 그날의 할 일을 펼쳐 보고 입력한다.
const $ = (sel) => document.querySelector(sel);
const daysBox = $('#days');

const WEEKDAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

// ---- 날짜 도우미 (내 컴퓨터 시간 기준, YYYY-MM-DD) ----
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => new Date(`${s}T00:00:00`);
const today = () => ymd(new Date());
function addDays(s, n) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
// 그 날짜가 속한 주의 월요일
function mondayOf(s) {
  const d = parse(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}

// ---- 화면 상태 ----
let weekStart = mondayOf(today());   // 보고 있는 주의 월요일
const open = new Set([today()]);     // 펼쳐 둔 요일(날짜)들 — 처음엔 오늘만 펼침
let todos = [];
let routines = [];                   // 반복 일정
let checks = new Set();              // "routineId|YYYY-MM-DD" — 그날 한 반복 일정

const DAY_LABELS = ['월', '화', '수', '목', '금', '토', '일'];
const dayIdx = (s) => (parse(s).getDay() + 6) % 7; // 월=0 … 일=6
// 그 날짜에 해당하는 반복 일정 (등록한 날 이후 + 고른 요일)
const routinesOn = (date) => routines.filter((r) => r.start_date <= date && r.days[dayIdx(date)] === '1');
const isChecked = (r, date) => checks.has(`${r.id}|${date}`);
function daysText(days) {
  if (days === '1111111') return '매일';
  if (days === '1111100') return '평일';
  if (days === '0000011') return '주말';
  return DAY_LABELS.filter((_, i) => days[i] === '1').join('·');
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    showAuth('로그인이 필요합니다. 다시 로그인해 주세요.');
    throw new Error('로그인이 필요합니다.');
  }
  if (!res.ok) throw new Error(data.error || '요청에 실패했습니다.');
  return data;
}

// ---- 로그인 (Supabase 모드) ----
// 토큰은 서버가 httpOnly 쿠키로 관리한다. 화면 코드는 토큰을 직접 보지도 저장하지도 않는다.
function showAuth(message = '') {
  $('#app').hidden = true;
  $('#userbar').hidden = true;
  $('#auth').hidden = false;
  $('#auth-msg').textContent = message;
  $('#auth-email').focus();
}

function showApp(user) {
  $('#auth').hidden = true;
  $('#app').hidden = false;
  $('#userbar').hidden = !user;
  if (user) $('#user-email').textContent = user.email;
}

let authMode = 'login';
document.querySelectorAll('#auth-form button[type="submit"]').forEach((b) => {
  b.addEventListener('click', () => { authMode = b.dataset.mode; });
});
$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const msg = $('#auth-msg');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = '이메일 형식을 확인해 주세요.'; return; }
  if (password.length < 6) { msg.textContent = '비밀번호는 6자 이상이어야 합니다.'; return; }
  msg.textContent = authMode === 'signup' ? '가입하는 중...' : '로그인하는 중...';
  try {
    const data = await api('POST', `/api/auth/${authMode}`, { email, password });
    if (data?.message) { msg.textContent = data.message; return; } // 이메일 확인이 필요한 경우
    $('#auth-password').value = '';
    showApp(data.user);
    load();
  } catch (err) {
    msg.textContent = err.message;
  }
});

$('#logout').addEventListener('click', async () => {
  await api('POST', '/api/auth/logout').catch(() => {});
  todos = [];
  routines = [];
  checks = new Set();
  daysBox.innerHTML = '';
  showAuth('로그아웃했습니다.');
});

// 처음 열 때: 저장 위치와 로그인 상태 확인
async function start() {
  let me;
  try {
    me = await api('GET', '/api/auth/me');
  } catch (e) {
    showApp(null);
    $('#summary').textContent = location.protocol === 'file:'
      ? '파일로 열면 동작하지 않습니다. 서버를 켜고(npm start) 브라우저에서 http://localhost:3000 을 여세요.'
      : `서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인하세요. (${e.message})`;
    return;
  }
  if (me.authRequired && !me.user) return showAuth();
  showApp(me.user);
  load();
}

async function load(focusKey) {
  try {
    const [t, r] = await Promise.all([
      api('GET', '/api/todos'),
      api('GET', `/api/routines?from=${weekStart}&to=${addDays(weekStart, 6)}`),
    ]);
    todos = t;
    routines = r.routines;
    checks = new Set(r.checks.map((c) => `${c.routine_id}|${c.date}`));
  } catch (e) {
    // index.html을 파일로 직접 열면(file://) 백엔드가 없어서 요청이 실패한다
    $('#summary').textContent = location.protocol === 'file:'
      ? '파일로 열면 동작하지 않습니다. 서버를 켜고(npm start) 브라우저에서 http://localhost:3000 을 여세요.'
      : `서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인하세요. (${e.message})`;
    return;
  }
  render();
  if (focusKey !== undefined) {
    daysBox.querySelector(`.add[data-key="${focusKey}"] input`)?.focus();
  }
}

// ---- 상단: 오늘 요일 + 날짜·시각 ----
function renderHero() {
  const d = new Date();
  $('#weekday').textContent = WEEKDAYS[d.getDay()];
  const time = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  $('#now').textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 — ${time}`;
}

// ---- 주간 목록 ----
function render() {
  const now = today();
  const weekEnd = addDays(weekStart, 6);
  const fmt = (s) => `${parse(s).getMonth() + 1}. ${parse(s).getDate()}`;
  $('#week-range').textContent = `${fmt(weekStart)} – ${fmt(weekEnd)}`;
  $('#this-week').hidden = weekStart === mondayOf(now);

  const inWeek = todos.filter((t) => t.due_date && t.due_date >= weekStart && t.due_date <= weekEnd);
  let total = inWeek.length;
  let left = inWeek.filter((t) => !t.done).length;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    for (const r of routinesOn(date)) {
      total++;
      if (!isChecked(r, date)) left++;
    }
  }
  $('#summary').textContent = `이 주 ${total}개 중 ${left}개 남음 (반복 일정 포함)`;

  daysBox.innerHTML = '';

  // 이번 주를 볼 때만: 지난주 이전에 끝내지 못한 할 일
  if (weekStart === mondayOf(now)) {
    const overdue = todos.filter((t) => !t.done && t.due_date && t.due_date < weekStart);
    if (overdue.length) {
      daysBox.append(daySection({
        key: 'overdue', title: 'OVERDUE', sub: '지난 주 이전', items: overdue,
        past: true, showDate: true, canAdd: false,
      }));
    }
  }

  // 월요일 ~ 일요일
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStart, i);
    const items = todos.filter((t) => t.due_date === date);
    daysBox.append(daySection({
      key: date,
      title: WEEKDAYS[parse(date).getDay()],
      sub: date === now ? `${fmt(date)} · TODAY` : fmt(date),
      items,
      dayRoutines: routinesOn(date),
      today: date === now,
      past: date < now && items.some((t) => !t.done),
      canAdd: true,
    }));
  }

  // 날짜 없는 할 일
  daysBox.append(daySection({
    key: '', title: 'SOMEDAY', sub: '날짜 없음',
    items: todos.filter((t) => !t.due_date), canAdd: true,
  }));

  // 반복 일정 관리
  daysBox.append(routineSection());
}

// 요일 칸 하나: 제목 줄(누르면 펼침/접힘) + 할 일 목록 + 입력칸
function daySection({ key, title, sub, items, dayRoutines = [], today: isToday, past, showDate, canAdd }) {
  const isOpen = open.has(key);
  const section = document.createElement('section');
  section.className = 'day';
  if (isOpen) section.classList.add('open');
  if (isToday) section.classList.add('today');
  if (past) section.classList.add('past');

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'day-head';
  head.setAttribute('aria-expanded', String(isOpen));
  const h2 = document.createElement('h2');
  h2.textContent = title;
  const subEl = document.createElement('span');
  subEl.className = 'date';
  subEl.textContent = sub;
  const count = document.createElement('span');
  count.className = 'count';
  const all = items.length + dayRoutines.length;
  const left = items.filter((t) => !t.done).length + dayRoutines.filter((r) => !isChecked(r, key)).length;
  count.textContent = all ? `${left}/${all}` : '';
  head.append(h2, subEl, count);
  head.addEventListener('click', () => toggleOpen(key));
  section.append(head);

  if (!isOpen) return section;

  const body = document.createElement('div');
  body.className = 'day-body';
  const ul = document.createElement('ul');
  for (const r of dayRoutines) ul.append(routineItem(r, key));
  if (all === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '할 일이 없습니다.';
    ul.append(li);
  }
  for (const todo of items) ul.append(todoItem(todo, showDate));
  body.append(ul);
  if (canAdd) body.append(addForm(key));
  section.append(body);
  return section;
}

function toggleOpen(key) {
  if (open.has(key)) open.delete(key);
  else open.add(key);
  render();
  if (open.has(key)) daysBox.querySelector(`.add[data-key="${key}"] input`)?.focus();
}

// 요일 칸 안의 반복 일정 한 줄: 체크하면 그날만 완료
function routineItem(r, date) {
  const li = document.createElement('li');
  li.className = 'routine';
  const done = isChecked(r, date);
  if (done) li.classList.add('done');

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = done;
  const future = date > today();
  check.disabled = future;
  check.title = future ? '오늘까지만 체크할 수 있습니다' : done ? '체크 해제' : '오늘 했어요';
  check.addEventListener('change', () => setRoutineCheck(r.id, date, check.checked));

  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.textContent = '↻';
  icon.title = `반복 일정 (${daysText(r.days)})`;

  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = r.title;

  li.append(check, icon, title);
  return li;
}

// 맨 아래 ROUTINE 칸: 반복 일정 목록·삭제 + 추가(제목 + 요일 고르기)
function routineSection() {
  const key = 'routine';
  const isOpen = open.has(key);
  const section = document.createElement('section');
  section.className = 'day routine-box';
  if (isOpen) section.classList.add('open');

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'day-head';
  head.setAttribute('aria-expanded', String(isOpen));
  const h2 = document.createElement('h2');
  h2.textContent = 'ROUTINE';
  const sub = document.createElement('span');
  sub.className = 'date';
  sub.textContent = '↻ 반복 일정';
  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = routines.length ? `${routines.length}개` : '';
  head.append(h2, sub, count);
  head.addEventListener('click', () => toggleOpen(key));
  section.append(head);
  if (!isOpen) return section;

  const body = document.createElement('div');
  body.className = 'day-body';
  const ul = document.createElement('ul');
  if (routines.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '반복 일정이 없습니다. 독서 10분, 헬스장 가기처럼 매번 하는 일을 넣어 보세요.';
    ul.append(li);
  }
  for (const r of routines) {
    const li = document.createElement('li');
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.textContent = '↻';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = r.title;
    const when = document.createElement('span');
    when.className = 'when';
    when.textContent = daysText(r.days);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'delete';
    del.textContent = '삭제';
    del.addEventListener('click', () => removeRoutine(r));
    li.append(icon, title, when, del);
    ul.append(li);
  }
  body.append(ul, routineForm());
  section.append(body);
  return section;
}

function routineForm() {
  const form = document.createElement('form');
  form.className = 'add';
  form.dataset.key = 'routine';
  form.noValidate = true;
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Add a routine... (예: 독서 10분)';
  input.maxLength = 200;
  input.autocomplete = 'off';
  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.textContent = '추가';

  // 요일 고르기: 기본값 매일
  const chips = document.createElement('div');
  chips.className = 'chips';
  const picked = [true, true, true, true, true, true, true];
  DAY_LABELS.forEach((label, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = label;
    chip.setAttribute('aria-pressed', 'true');
    chip.addEventListener('click', () => {
      picked[i] = !picked[i];
      chip.setAttribute('aria-pressed', String(picked[i]));
      err.textContent = '';
    });
    chips.append(chip);
  });

  const err = document.createElement('p');
  err.className = 'error';
  err.setAttribute('role', 'alert');
  form.append(input, btn, chips, err);

  input.addEventListener('input', () => { err.textContent = ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = input.value.trim();
    const days = picked.map((p) => (p ? '1' : '0')).join('');
    if (title.length < 2) {
      err.textContent = '반복 일정은 2자 이상 입력해 주세요.';
      input.focus();
      return;
    }
    if (days === '0000000') {
      err.textContent = '요일을 하루 이상 골라 주세요.';
      return;
    }
    try {
      await api('POST', '/api/routines', { title, days });
      load('routine');
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
  return form;
}

async function setRoutineCheck(id, date, done) {
  try {
    await api(done ? 'PUT' : 'DELETE', `/api/routines/${id}/checks/${date}`);
  } catch (e) {
    alert(e.message);
  }
  load();
}

async function removeRoutine(r) {
  if (!confirm(`"${r.title}" 반복 일정을 삭제할까요? 체크 기록도 함께 지워집니다.`)) return;
  try {
    await api('DELETE', `/api/routines/${r.id}`);
  } catch (e) {
    alert(e.message);
  }
  load();
}

function todoItem(todo, showDate) {
  const li = document.createElement('li');
  const overdue = !todo.done && todo.due_date && todo.due_date < today();
  if (todo.done) li.classList.add('done');
  if (overdue) li.classList.add('overdue');

  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = todo.done;
  check.title = todo.done ? '완료 해제' : '완료 표시';
  check.addEventListener('change', () => update(todo.id, { done: check.checked }));

  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = todo.title; // textContent로 넣어 HTML로 해석되지 않게 함

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = overdue ? (showDate ? todo.due_date.slice(5).replace('-', '/') : '마감 지남') : '';

  // 마감일 수정: 다른 날로 옮기면 그 요일 칸으로 이동한다
  const due = document.createElement('input');
  due.type = 'date';
  due.value = todo.due_date || '';
  due.title = '마감일 수정';
  due.addEventListener('change', () => update(todo.id, { due_date: due.value || null }));

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'delete';
  del.textContent = '삭제';
  del.addEventListener('click', () => remove(todo.id));

  li.append(check, title, badge, due, del);
  return li;
}

// 요일 칸 안의 입력칸: 마감일은 그 요일 날짜로 자동 지정
function addForm(key) {
  const form = document.createElement('form');
  form.className = 'add';
  form.dataset.key = key;
  form.noValidate = true;
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Add a new task... (2자 이상)';
  input.maxLength = 200;
  input.autocomplete = 'off';
  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.textContent = '추가';
  const err = document.createElement('p');
  err.className = 'error';
  err.setAttribute('role', 'alert');
  form.append(input, btn, err);

  input.addEventListener('input', () => { err.textContent = ''; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = input.value.trim();
    // 화면 검증: 잘못 입력한 값을 빨리 알려 준다 (최종 검증은 백엔드)
    if (title.length < 2) {
      err.textContent = '할 일은 2자 이상 입력해 주세요.';
      input.focus();
      return;
    }
    try {
      await api('POST', '/api/todos', { title, due_date: key || null });
      load(key);
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
  return form;
}

async function update(id, changes) {
  try {
    const t = await api('PATCH', `/api/todos/${id}`, changes);
    if (t?.due_date) open.add(t.due_date); // 옮긴 날짜 칸을 펼쳐서 보이게
  } catch (e) {
    alert(e.message);
  }
  load();
}

async function remove(id) {
  try {
    await api('DELETE', `/api/todos/${id}`);
  } catch (e) {
    alert(e.message);
  }
  load();
}

// ---- 주 이동 ----
function goToWeek(start, openDate) {
  weekStart = start;
  if (openDate) open.add(openDate);
  load(); // 주가 바뀌면 그 주의 반복 일정 체크 기록을 다시 읽는다
}
$('#prev-week').addEventListener('click', () => goToWeek(addDays(weekStart, -7)));
$('#next-week').addEventListener('click', () => goToWeek(addDays(weekStart, 7)));
$('#this-week').addEventListener('click', () => goToWeek(mondayOf(today()), today()));
$('#jump-date').addEventListener('change', (e) => {
  const d = e.target.value;
  if (d) goToWeek(mondayOf(d), d);
  e.target.value = '';
});

renderHero();
setInterval(renderHero, 30_000);
start();
