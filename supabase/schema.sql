-- Todo 앱 Supabase 스키마: 표 3개 + RLS(행 수준 보안)
-- Supabase 대시보드 → SQL Editor에 전체를 붙여 넣고 Run 하세요. (여러 번 실행해도 안전)
-- 세 표 모두 user_id에 "주인"을 기록하고, 로그인한 사용자는 자기 행에만 접근할 수 있습니다.

-- ============ 1. 표 ============

-- 할 일
create table if not exists public.todos (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 2 and 200),
  due_date   date,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

-- 반복 일정 (days: 월~일 7자리, 1 = 그 요일에 함. 예: 1010100 = 월·수·금)
create table if not exists public.routines (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 2 and 200),
  days       text not null check (days ~ '^[01]{7}$' and days <> '0000000'),
  start_date date not null,
  created_at timestamptz not null default now()
);

-- 반복 일정을 그날 했다는 기록 (routines 1 : N routine_checks)
create table if not exists public.routine_checks (
  routine_id bigint not null references public.routines (id) on delete cascade,
  date       date   not null,
  user_id    uuid   not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (routine_id, date)
);

-- 자주 하는 조회(내 할 일, 내 반복 일정, 이번 주 체크)에 맞춘 색인
create index if not exists todos_user_due_idx on public.todos (user_id, due_date);
create index if not exists routines_user_idx on public.routines (user_id);
create index if not exists routine_checks_user_date_idx on public.routine_checks (user_id, date);

-- ============ 2. 권한: 로그인한 사용자(authenticated)만, 비로그인(anon)은 불가 ============

revoke all on public.todos, public.routines, public.routine_checks from anon;
grant select, insert, update, delete on public.todos, public.routines, public.routine_checks to authenticated;

-- ============ 3. RLS 켜기 ============

alter table public.todos          enable row level security;
alter table public.routines       enable row level security;
alter table public.routine_checks enable row level security;

-- ============ 4. RLS 정책: 자기 행(user_id = 로그인한 사용자)만 ============

-- todos
drop policy if exists "todos: 내 것만 조회" on public.todos;
drop policy if exists "todos: 내 것만 추가" on public.todos;
drop policy if exists "todos: 내 것만 수정" on public.todos;
drop policy if exists "todos: 내 것만 삭제" on public.todos;
create policy "todos: 내 것만 조회" on public.todos for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "todos: 내 것만 추가" on public.todos for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "todos: 내 것만 수정" on public.todos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "todos: 내 것만 삭제" on public.todos for delete to authenticated
  using ((select auth.uid()) = user_id);

-- routines
drop policy if exists "routines: 내 것만 조회" on public.routines;
drop policy if exists "routines: 내 것만 추가" on public.routines;
drop policy if exists "routines: 내 것만 삭제" on public.routines;
create policy "routines: 내 것만 조회" on public.routines for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "routines: 내 것만 추가" on public.routines for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "routines: 내 것만 삭제" on public.routines for delete to authenticated
  using ((select auth.uid()) = user_id);
-- (반복 일정 수정은 PRD 범위 밖이라 update 정책을 두지 않음 → 수정 요청은 거부됨)

-- routine_checks: 내 기록이면서, 체크 대상 반복 일정도 내 것이어야 함
drop policy if exists "checks: 내 것만 조회" on public.routine_checks;
drop policy if exists "checks: 내 것만 추가" on public.routine_checks;
drop policy if exists "checks: 내 것만 삭제" on public.routine_checks;
create policy "checks: 내 것만 조회" on public.routine_checks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "checks: 내 것만 추가" on public.routine_checks for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.routines r where r.id = routine_id and r.user_id = (select auth.uid()))
  );
create policy "checks: 내 것만 삭제" on public.routine_checks for delete to authenticated
  using ((select auth.uid()) = user_id);
