// 로컬 SQLite DB (todo.db 파일 하나). Node 내장 node:sqlite 사용 — 별도 빌드 불필요.
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.env.DB_FILE || 'todo.db');

db.exec(`PRAGMA foreign_keys = ON`); // 반복 일정 삭제 시 체크 기록도 함께 지우기(ON DELETE CASCADE)

db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 200),
    due_date   TEXT    CHECK (due_date IS NULL OR due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    done       INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// 반복 일정: days = 월~일 7자리 (1=그 요일에 함). 예) 1111111 매일, 1010100 월·수·금
db.exec(`
  CREATE TABLE IF NOT EXISTS routines (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT    NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 200),
    days       TEXT    NOT NULL CHECK (days GLOB '[01][01][01][01][01][01][01]' AND days <> '0000000'),
    start_date TEXT    NOT NULL CHECK (start_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// 반복 일정을 그날 했다는 기록 (routines 1 : N routine_checks)
db.exec(`
  CREATE TABLE IF NOT EXISTS routine_checks (
    routine_id INTEGER NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
    date       TEXT    NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
    PRIMARY KEY (routine_id, date)
  )
`);

// 모든 SQL은 자리표(?)를 쓰는 파라미터화 쿼리 — 입력값을 문자열로 이어 붙이지 않는다.
const stmt = {
  all: db.prepare(`SELECT * FROM todos ORDER BY due_date IS NULL, due_date, id`),
  byDate: db.prepare(`SELECT * FROM todos WHERE due_date = ? ORDER BY id`),
  get: db.prepare(`SELECT * FROM todos WHERE id = ?`),
  insert: db.prepare(`INSERT INTO todos (title, due_date) VALUES (?, ?)`),
  setDone: db.prepare(`UPDATE todos SET done = ? WHERE id = ?`),
  setDue: db.prepare(`UPDATE todos SET due_date = ? WHERE id = ?`),
  remove: db.prepare(`DELETE FROM todos WHERE id = ?`),

  routinesAll: db.prepare(`SELECT * FROM routines ORDER BY id`),
  routineGet: db.prepare(`SELECT * FROM routines WHERE id = ?`),
  routineInsert: db.prepare(`INSERT INTO routines (title, days, start_date) VALUES (?, ?, ?)`),
  routineRemove: db.prepare(`DELETE FROM routines WHERE id = ?`),
  checksInRange: db.prepare(`SELECT routine_id, date FROM routine_checks WHERE date BETWEEN ? AND ? ORDER BY date`),
  checkAdd: db.prepare(`INSERT OR IGNORE INTO routine_checks (routine_id, date) VALUES (?, ?)`),
  checkRemove: db.prepare(`DELETE FROM routine_checks WHERE routine_id = ? AND date = ?`),
};

const toTodo = (row) => row && { ...row, done: row.done === 1 };

export function listTodos(date) {
  const rows = date ? stmt.byDate.all(date) : stmt.all.all();
  return rows.map(toTodo);
}

export function getTodo(id) {
  return toTodo(stmt.get.get(id));
}

export function createTodo(title, dueDate) {
  const { lastInsertRowid } = stmt.insert.run(title, dueDate);
  return getTodo(lastInsertRowid);
}

export function updateTodo(id, { done, dueDate }) {
  if (done !== undefined) stmt.setDone.run(done ? 1 : 0, id);
  if (dueDate !== undefined) stmt.setDue.run(dueDate, id);
  return getTodo(id);
}

export function deleteTodo(id) {
  return stmt.remove.run(id).changes > 0;
}

// ---- 반복 일정 ----
export function listRoutines() {
  return stmt.routinesAll.all();
}

export function getRoutine(id) {
  return stmt.routineGet.get(id);
}

export function createRoutine(title, days, startDate) {
  const { lastInsertRowid } = stmt.routineInsert.run(title, days, startDate);
  return getRoutine(lastInsertRowid);
}

export function deleteRoutine(id) {
  return stmt.routineRemove.run(id).changes > 0;
}

export function listChecks(from, to) {
  return stmt.checksInRange.all(from, to);
}

export function setCheck(routineId, date, done) {
  if (done) stmt.checkAdd.run(routineId, date);
  else stmt.checkRemove.run(routineId, date);
}
