// Supabase(클라우드 Postgres) 저장소. db.js(SQLite)와 같은 함수 모양을 가진다.
// 모든 함수는 ctx.client(로그인한 사용자의 토큰을 실은 Supabase 클라이언트)로 요청한다.
// → Supabase가 그 사용자 기준으로 RLS를 적용하므로, 다른 사람의 행은 조회·수정·삭제되지 않는다.
// user_id는 보내지 않는다. DB의 기본값 auth.uid()가 로그인한 사용자로 채운다.

const TODO_COLS = 'id, title, due_date, done, created_at';
const ROUTINE_COLS = 'id, title, days, start_date, created_at';

function check({ data, error }) {
  if (error) throw new Error(`Supabase 오류: ${error.message}`);
  return data;
}

// ---- 할 일 ----
export async function listTodos({ client }, date) {
  let q = client.from('todos').select(TODO_COLS);
  q = date
    ? q.eq('due_date', date).order('id')
    : q.order('due_date', { ascending: true, nullsFirst: false }).order('id');
  return check(await q);
}

export async function getTodo({ client }, id) {
  return check(await client.from('todos').select(TODO_COLS).eq('id', id).maybeSingle());
}

export async function createTodo({ client }, title, dueDate) {
  return check(await client.from('todos').insert({ title, due_date: dueDate }).select(TODO_COLS).single());
}

export async function updateTodo({ client }, id, { done, dueDate }) {
  const patch = {};
  if (done !== undefined) patch.done = done;
  if (dueDate !== undefined) patch.due_date = dueDate;
  return check(await client.from('todos').update(patch).eq('id', id).select(TODO_COLS).maybeSingle());
}

export async function deleteTodo({ client }, id) {
  const rows = check(await client.from('todos').delete().eq('id', id).select('id'));
  return rows.length > 0;
}

// ---- 반복 일정 ----
export async function listRoutines({ client }) {
  return check(await client.from('routines').select(ROUTINE_COLS).order('id'));
}

export async function getRoutine({ client }, id) {
  return check(await client.from('routines').select(ROUTINE_COLS).eq('id', id).maybeSingle());
}

export async function createRoutine({ client }, title, days, startDate) {
  return check(
    await client.from('routines').insert({ title, days, start_date: startDate }).select(ROUTINE_COLS).single(),
  );
}

export async function deleteRoutine({ client }, id) {
  const rows = check(await client.from('routines').delete().eq('id', id).select('id'));
  return rows.length > 0;
}

export async function listChecks({ client }, from, to) {
  return check(
    await client.from('routine_checks').select('routine_id, date').gte('date', from).lte('date', to).order('date'),
  );
}

export async function setCheck({ client }, routineId, date, done) {
  if (done) {
    // 이미 체크돼 있으면 그대로 둔다 (ON CONFLICT DO NOTHING)
    check(
      await client
        .from('routine_checks')
        .upsert({ routine_id: routineId, date }, { onConflict: 'routine_id,date', ignoreDuplicates: true }),
    );
  } else {
    check(await client.from('routine_checks').delete().eq('routine_id', routineId).eq('date', date));
  }
}
