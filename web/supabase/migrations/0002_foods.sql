-- 0002: "기타 · 직접 입력" — 모델 클래스가 없는 음식도 식약처 음식 DB에서 찾아 기록한다.
-- 실행 순서: 이 파일을 SQL Editor에서 한 번 실행 → Table Editor에서 foods 테이블에 ml/data/foods_seed.csv 임포트.

-- 식약처 「전국통합식품영양성분정보(음식)」 전체, 1인분 값 (ml/data/build_food_seed.py)
create table foods (
  code text primary key,           -- 식품코드
  name text not null,
  origin text not null,            -- 식품기원명 (산업체급식, 외식 …)
  serving text not null,           -- 1인분 중량 표기 (예: 632.4ml)
  rank int not null,               -- 출처 우선순위: 학식과 비슷한 산업체급식이 0
  kcal numeric not null,
  carb numeric not null,
  protein numeric not null,
  fat numeric not null,
  sodium numeric not null,         -- mg
  -- 검색용: 띄어쓰기·밑줄을 뺀 이름 ("아욱된장국"으로 "아욱 된장국"을 찾는다), 이름 길이 (짧은 이름 먼저)
  search text generated always as (replace(replace(name, ' ', ''), '_', '')) stored,
  len int generated always as (char_length(name)) stored
);
alter table foods enable row level security;
create policy "foods read" on foods for select using (true);

-- 직접 입력으로 처음 고른 음식은 menus 행이 된다. 같은 음식(식품코드)은 한 행만.
alter table menus add column food_code text unique references foods;

-- 로그인 사용자가 foods의 음식을 기록할 때 menus id를 받는다. menus 쓰기는 관리자만이라 security definer로 대신 넣는다.
create function menu_for_food(food text) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  f foods;
  mid bigint;
  nm text;
begin
  select id into mid from menus where food_code = food;
  if mid is not null then return mid; end if;
  select * into f from foods where code = food;
  if not found then raise exception 'unknown food %', food; end if;
  -- 이름이 겹치면 출처를 붙인다 (같은 음식이 산업체급식·외식 등 출처별로 따로 있음)
  nm := replace(f.name, '_', ' ');
  if exists (select 1 from menus where name = nm) then nm := nm || ' (' || split_part(f.origin, '(', 1) || ')'; end if;
  if exists (select 1 from menus where name = nm) then nm := nm || ' ' || f.code; end if;
  insert into menus (name, kcal, carb, protein, fat, sodium, food_code)
  values (nm, f.kcal, f.carb, f.protein, f.fat, f.sodium, f.code)
  on conflict (food_code) do nothing
  returning id into mid;
  if mid is null then select id into mid from menus where food_code = food; end if; -- 동시에 같은 음식을 넣은 경우
  return mid;
end $$;
revoke execute on function menu_for_food(text) from public, anon;
grant execute on function menu_for_food(text) to authenticated;
