-- 0004: 메뉴 청문회 보강. 0003 다음에 Supabase SQL Editor에서 한 번 실행한다.
-- update 정책이 user_id만 보므로, 사용자가 REST로 직접 calls·status·created_at을 바꾸거나 행을 직접 넣어
-- 회차당 호출 4회·하루 5회 제한을 피할 수 있었다. 트리거로 막는다.

create or replace function menu_hearings_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    -- 같은 사용자의 insert를 줄 세워, 동시에 여러 번 보내도 하루 한도(서버 DAILY_LIMIT = 5)를 못 넘게 한다
    perform pg_advisory_xact_lock(hashtext('menu_hearings:' || new.user_id::text));
    if (select count(*) from menu_hearings
        where user_id = new.user_id
          and created_at >= (date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')) >= 5 then
      raise exception 'daily_limit';
    end if;
    -- 날짜를 과거로 넣어 한도를 피하거나, 판결·호출 수를 미리 채워 넣지 못하게 서버 값으로 고정한다
    new.created_at := now();
    new.expires_at := now() + interval '30 days';
    new.status := 'opened';
    new.calls := 0;
    new.verdict := null;
    new.verdict_source := null;
    return new;
  end if;
  -- 판결이 난 회차는 그대로, 호출 수는 줄지 않고, 소유·식사·날짜는 바뀌지 않는다
  if old.status = 'judged'
     or new.calls < old.calls
     or new.user_id <> old.user_id
     or new.meal_log_id <> old.meal_log_id
     or new.request_id <> old.request_id
     or new.snapshot_hash <> old.snapshot_hash
     or new.created_at <> old.created_at
     or new.expires_at <> old.expires_at then
    raise exception 'hearing_locked';
  end if;
  return new;
end $$;

create trigger menu_hearings_guard before insert or update on menu_hearings
  for each row execute function menu_hearings_guard();

-- 외래 키에 인덱스가 없어 기록 조회(meal_items 조인·RLS exists)와 기록 삭제(cascade)가 표 전체를 훑었다
create index if not exists meal_items_meal_log_id_idx on meal_items (meal_log_id);
create index if not exists predictions_meal_item_id_idx on predictions (meal_item_id);
create index if not exists menu_hearings_meal_log_id_idx on menu_hearings (meal_log_id);
