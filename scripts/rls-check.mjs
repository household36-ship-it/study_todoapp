// RLS 확인 스크립트: 계정 B가 계정 A의 할 일을 조회·수정·삭제할 수 없는지 확인한다.
// 실행: 서버를 켠 상태에서  node scripts/rls-check.mjs
// 비밀번호는 이 컴퓨터의 터미널에서만 입력되고, 화면에 표시되거나 파일에 저장되지 않는다.
import readline from 'node:readline';
import { createClient } from '@supabase/supabase-js';

process.loadEnvFile('.env');
const APP = `http://localhost:${process.env.PORT || 3000}`;
const URL = process.env.SUPABASE_URL.trim();
const KEY = process.env.SUPABASE_PUBLISHABLE_KEY.trim();

// ---- 입력 (비밀번호는 * 로 가림) ----
function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : s.replace(/[^\r\n]/g, '*'));
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

// ---- 앱 API 호출 (로그인 쿠키 유지) ----
async function appLogin(email, password) {
  const res = await fetch(`${APP}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`${email} → ${(await res.json()).error}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return (method, path, body) =>
    fetch(`${APP}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
}

const results = [];
function record(ok, text) {
  results.push(`${ok ? '✅' : '❌'} ${text}`);
  console.log(results.at(-1));
}

console.log('\n=== RLS 확인: 계정 B가 계정 A의 할 일에 접근할 수 있는가 ===\n');
const emailA = await ask('계정 A 이메일: ');
const passA = await ask('계정 A 비밀번호: ', true);
const emailB = await ask('계정 B 이메일: ');
const passB = await ask('계정 B 비밀번호: ', true);
console.log('');

try {
  // A로 로그인해서 A의 할 일 하나를 고른다
  const asA = await appLogin(emailA, passA);
  const listA = await (await asA('GET', '/api/todos')).json();
  if (!listA.length) throw new Error('계정 A에 할 일이 없습니다. A로 할 일을 하나 넣고 다시 실행하세요.');
  const target = listA[0];
  console.log(`대상: 계정 A의 할 일 #${target.id} "${target.title}" (완료: ${target.done})\n`);

  // ---- 1) 앱(백엔드 API)을 통해 B가 시도 ----
  const asB = await appLogin(emailB, passB);
  const listB = await (await asB('GET', '/api/todos')).json();
  record(!listB.some((t) => t.id === target.id), `[앱] B의 목록에 A의 할 일이 보이지 않음 (B의 할 일 ${listB.length}개)`);

  const patch = await asB('PATCH', `/api/todos/${target.id}`, { done: !target.done });
  record(patch.status === 404, `[앱] B가 A의 할 일 완료 표시 시도 → HTTP ${patch.status} ${patch.status === 404 ? '(찾을 수 없음)' : ''}`);

  const del = await asB('DELETE', `/api/todos/${target.id}`);
  record(del.status === 404, `[앱] B가 A의 할 일 삭제 시도 → HTTP ${del.status} ${del.status === 404 ? '(찾을 수 없음)' : ''}`);

  // ---- 2) 앱을 거치지 않고 Supabase에 직접 B의 토큰으로 시도 (RLS가 DB에서 막는지) ----
  const sbA = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data: aData, error: aErr } = await sbA.auth.signInWithPassword({ email: emailA, password: passA });
  if (aErr) throw new Error(`A Supabase 로그인 실패: ${aErr.message}`);
  const userIdA = aData.user.id;
  await sbA.auth.signOut({ scope: 'local' }); // 이 스크립트의 세션만 끝냄 (브라우저·앱 세션은 유지)

  const sb = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error: loginErr } = await sb.auth.signInWithPassword({ email: emailB, password: passB });
  if (loginErr) throw new Error(`B Supabase 로그인 실패: ${loginErr.message}`);

  const sel = await sb.from('todos').select('id').eq('id', target.id);
  record(!sel.error && sel.data.length === 0, `[DB 직접] B가 A의 할 일 조회 → ${sel.data?.length ?? 0}행 반환`);

  const upd = await sb.from('todos').update({ title: 'B가 바꿈' }).eq('id', target.id).select('id');
  record(!upd.error && upd.data.length === 0, `[DB 직접] B가 A의 할 일 제목 수정 → ${upd.data?.length ?? 0}행 바뀜`);

  const rem = await sb.from('todos').delete().eq('id', target.id).select('id');
  record(!rem.error && rem.data.length === 0, `[DB 직접] B가 A의 할 일 삭제 → ${rem.data?.length ?? 0}행 지워짐`);

  const ins = await sb.from('todos').insert({ title: 'A인 척', user_id: userIdA }).select('id');
  record(
    !!ins.error,
    `[DB 직접] B가 A의 user_id로 할 일 추가 → ${ins.error ? `거부됨 (${ins.error.code === '42501' ? 'RLS 정책 위반' : ins.error.message})` : '추가됨!'}`,
  );
  await sb.auth.signOut({ scope: 'local' });

  // ---- 3) A의 할 일이 그대로인지 ----
  const afterRes = await asA('GET', '/api/todos');
  if (!afterRes.ok) throw new Error(`A 목록 다시 읽기 실패: HTTP ${afterRes.status} ${(await afterRes.json()).error}`);
  const after = (await afterRes.json()).find((t) => t.id === target.id);
  record(
    after && after.title === target.title && after.done === target.done,
    `[앱] A로 다시 확인 → 할 일 #${target.id}가 그대로 남아 있음 (제목·완료 상태 변화 없음)`,
  );

  const pass = results.every((r) => r.startsWith('✅'));
  console.log(`\n=== 결과: ${pass ? '통과 — 다른 계정의 할 일은 조회·수정·삭제되지 않습니다' : '실패 항목이 있습니다'} ===`);
  console.log('(위 결과를 README의 확인 기록에 붙여 넣으세요. 이메일·비밀번호는 출력되지 않았습니다)\n');
} catch (e) {
  console.error(`\n오류: ${e.message}\n`);
  process.exitCode = 1;
}
