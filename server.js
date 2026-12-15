// 백엔드: 화면(public/)을 내보내고, /api/todos 요청을 받아 DB를 읽고 쓴다.
// 화면은 DB에 직접 접근하지 않고 이 API에만 요청한다.
import express from 'express';
import {
  listTodos, getTodo, createTodo, updateTodo, deleteTodo,
  listRoutines, getRoutine, createRoutine, deleteRoutine, listChecks, setCheck,
} from './db.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

// ---- 검증: 화면에서도 검사하지만 최종 판단은 백엔드가 한다 (PRD 5번) ----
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

function parseId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: '잘못된 id입니다.' });
    return null;
  }
  if (!getTodo(id)) {
    res.status(404).json({ error: '할 일을 찾을 수 없습니다.' });
    return null;
  }
  return id;
}

// ---- 엔드포인트 (CRUD) ----

// Read: 전체 목록, 또는 ?date=YYYY-MM-DD 로 그 날짜의 할 일만
app.get('/api/todos', (req, res) => {
  const { date } = req.query;
  if (date !== undefined && !isValidDate(date)) {
    return res.status(400).json({ error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });
  }
  res.json(listTodos(date));
});

// Create
app.post('/api/todos', (req, res) => {
  const { title, due_date } = req.body ?? {};
  const titleError = checkTitle(title);
  if (titleError) return res.status(400).json({ error: titleError });
  const due = parseDue(due_date);
  if (due.error) return res.status(400).json({ error: due.error });
  res.status(201).json(createTodo(title.trim(), due.value));
});

// Update: 완료 표시/해제, 마감일 수정
app.patch('/api/todos/:id', (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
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
  res.json(updateTodo(id, changes));
});

// Delete
app.delete('/api/todos/:id', (req, res) => {
  const id = parseId(req, res);
  if (id === null) return;
  deleteTodo(id);
  res.status(204).end();
});

// ---- 반복 일정 ----

// 내 컴퓨터(서버) 기준 오늘 날짜
function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 날짜의 요일 → days 문자열의 자리 (월=0 … 일=6)
const dayIndex = (ymd) => (new Date(`${ymd}T00:00:00Z`).getUTCDay() + 6) % 7;

function parseRoutineId(req, res) {
  const id = Number(req.params.id);
  const routine = Number.isInteger(id) && id > 0 ? getRoutine(id) : null;
  if (!routine) {
    res.status(404).json({ error: '반복 일정을 찾을 수 없습니다.' });
    return null;
  }
  return routine;
}

// Read: 반복 일정 전체 + 기간(from~to) 안의 체크 기록
app.get('/api/routines', (req, res) => {
  const { from, to } = req.query;
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    return res.status(400).json({ error: 'from, to는 YYYY-MM-DD 형식이고 from ≤ to여야 합니다.' });
  }
  res.json({ routines: listRoutines(), checks: listChecks(from, to) });
});

// Create: 제목 + 요일(월~일 7자리, 최소 하루)
app.post('/api/routines', (req, res) => {
  const { title, days } = req.body ?? {};
  const titleError = checkTitle(title, '반복 일정');
  if (titleError) return res.status(400).json({ error: titleError });
  if (typeof days !== 'string' || !/^[01]{7}$/.test(days) || days === '0000000') {
    return res.status(400).json({ error: '요일을 하루 이상 골라 주세요.' });
  }
  res.status(201).json(createRoutine(title.trim(), days, localToday()));
});

// Delete: 반복 일정과 그 체크 기록
app.delete('/api/routines/:id', (req, res) => {
  const routine = parseRoutineId(req, res);
  if (!routine) return;
  deleteRoutine(routine.id);
  res.status(204).end();
});

// 그날 체크(PUT) / 체크 해제(DELETE)
function handleCheck(done) {
  return (req, res) => {
    const routine = parseRoutineId(req, res);
    if (!routine) return;
    const { date } = req.params;
    if (!isValidDate(date)) return res.status(400).json({ error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' });
    if (date > localToday()) return res.status(400).json({ error: '오늘까지만 체크할 수 있습니다.' });
    if (date < routine.start_date) return res.status(400).json({ error: '반복 일정을 등록하기 전 날짜입니다.' });
    if (routine.days[dayIndex(date)] !== '1') return res.status(400).json({ error: '이 반복 일정을 하는 요일이 아닙니다.' });
    setCheck(routine.id, date, done);
    res.status(204).end();
  };
}
app.put('/api/routines/:id/checks/:date', handleCheck(true));
app.delete('/api/routines/:id/checks/:date', handleCheck(false));

app.listen(PORT, () => {
  console.log(`Todo 앱 실행 중: http://localhost:${PORT}`);
});
