-- 0003: 메뉴 청문회 (PRD_MENU_HEARING.md). Supabase SQL Editor에서 한 번 실행한다.
-- 0001·0002는 다시 실행하지 않는다.

-- 청문회의 열량 비교에 쓰는 메뉴 역할. 관리자만 정한다(menus 쓰기 정책 그대로). 모르면 unknown → 비교하지 않는다.
alter table menus
  add column hearing_role text not null default 'unknown'
    check (hearing_role in ('staple', 'main', 'side', 'soup', 'drink', 'unknown')),
  -- 같은 코너 안에서 이 메뉴가 다른 메뉴를 대신하는지(replace), 곁들여지는지(accompany)
  add column hearing_relation text not null default 'unknown'
    check (hearing_relation in ('replace', 'accompany', 'unknown'));

-- 청문회 한 회차. 입력 스냅샷과 검증을 통과한 출력만 저장한다. 사용자의 자유 입력 원문은 저장하지 않는다.
create table menu_hearings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  meal_log_id bigint not null references meal_logs on delete cascade, -- 기록을 지우면 회차도 지워진다
  request_id text not null,          -- 같은 버튼을 두 번 눌러도 회차는 하나 (멱등 키)
  snapshot_hash text not null,       -- 기록이 바뀌면 이 회차는 더 못 쓴다
  schema_version text not null,
  prompt_version text not null,
  consent_version text not null,
  status text not null check (status in ('opened', 'judged')),
  provider text,                     -- 호출한 API 주소의 호스트 (키는 저장하지 않는다)
  model text,
  calls int not null default 0 check (calls <= 4), -- 회차당 외부 호출 최대 4회
  snapshot jsonb not null,           -- 증인·사실 (서버가 계산)
  opening jsonb not null,
  opening_source text not null check (opening_source in ('ai', 'fallback')),
  verdict jsonb,
  verdict_source text check (verdict_source in ('ai', 'fallback')),
  reason_code text,
  action_id text,
  latency_ms jsonb not null default '{}',
  error_code text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  unique (user_id, request_id)
);
create index on menu_hearings (user_id, created_at);

alter table menu_hearings enable row level security;
-- 본인 회차만. 지우기 정책은 두지 않는다(하루 횟수 제한을 지워서 피하지 못하게). 기록 삭제 시 cascade로 지워진다.
create policy "own hearings read" on menu_hearings for select using (user_id = auth.uid());
create policy "own hearings insert" on menu_hearings for insert
  with check (user_id = auth.uid() and exists (select 1 from meal_logs l where l.id = meal_log_id and l.user_id = auth.uid()));
create policy "own hearings update" on menu_hearings for update using (user_id = auth.uid()) with check (user_id = auth.uid());
