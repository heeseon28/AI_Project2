// 서버에서 본인 식사·같은 끼니 식단표·오늘 기록을 읽어 사건 입력을 만든다.
// 클라이언트가 보낸 kcal·메뉴명은 믿지 않는다: 확인 결과(statuses)와 "이게 전부" 여부만 받는다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { addDays, kstDate } from "@/lib/date";
import { computeTargets, sumItems } from "@/lib/nutrition";
import type { Meal, Profile } from "@/lib/types";
import type { CaseInput } from "./rules";
import type { MenuInfo, OfferedStatus } from "./schema";

const MENU_COLS = "id, name, kcal, carb, protein, fat, sodium, hearing_role, hearing_relation";
type MenuRow = Omit<MenuInfo, "role" | "relation"> & { hearing_role: MenuInfo["role"] | null; hearing_relation: MenuInfo["relation"] | null };
const toInfo = (m: MenuRow): MenuInfo => ({
  id: m.id, name: m.name, kcal: m.kcal, carb: m.carb, protein: m.protein, fat: m.fat, sodium: m.sodium,
  role: m.hearing_role ?? "unknown", // 이 기능은 0003_hearing.sql이 실행돼 있어야 한다
  relation: m.hearing_relation ?? "unknown",
});
const MEALS: Meal[] = ["breakfast", "lunch", "dinner"];

export type MealForHearing = {
  id: number;
  date: string;
  meal: Meal;
  eaten: { menu: MenuInfo; portion: number }[];
  offered: MenuInfo[];
  notLogged: MenuInfo[]; // 식단표에 있었지만 기록에 없는 메뉴 → 준비 화면에서 확인받는다
  hash: string;
};

/** 기록이 바뀌었는지 알아보는 값 (메뉴·양·끼니·시각) */
function hashOf(log: { meal: string; eaten_at: string }, items: { menu_id: number; portion: number }[]) {
  const key = JSON.stringify([log.meal, log.eaten_at, items.map((i) => [i.menu_id, Number(i.portion)]).sort((a, b) => a[0] - b[0] || a[1] - b[1])]);
  return createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/** 본인 기록만 읽힌다 (RLS). 남의 id면 null */
export async function loadMeal(db: SupabaseClient, logId: number): Promise<MealForHearing | null> {
  const { data: log } = await db
    .from("meal_logs")
    .select(`id, eaten_at, meal, meal_items(menu_id, portion, menu:menus(${MENU_COLS}))`)
    .eq("id", logId)
    .maybeSingle<{ id: number; eaten_at: string; meal: Meal; meal_items: { menu_id: number; portion: number; menu: MenuRow }[] }>();
  if (!log) return null;
  const date = kstDate(new Date(log.eaten_at));
  const { data: weekly } = await db.from("weekly_menu").select(`menu:menus(${MENU_COLS})`).eq("date", date).eq("meal", log.meal).returns<{ menu: MenuRow }[]>();
  const offered = [...new Map((weekly ?? []).map((w) => [w.menu.id, toInfo(w.menu)])).values()];
  const eaten = log.meal_items.map((i) => ({ menu: toInfo(i.menu), portion: Number(i.portion) }));
  const eatenIds = new Set(eaten.map((e) => e.menu.id));
  return {
    id: log.id,
    date,
    meal: log.meal,
    eaten,
    offered,
    notLogged: offered.filter((o) => !eatenIds.has(o.id)),
    hash: hashOf(log, log.meal_items),
  };
}

/** 사건 입력 완성: 하루 목표·오늘 기록 합계·다음 식단 유무 */
export async function caseInput(
  db: SupabaseClient,
  profile: Profile,
  m: MealForHearing,
  statuses: Record<number, OfferedStatus>,
  complete: boolean,
): Promise<CaseInput> {
  const laterMeals = MEALS.slice(MEALS.indexOf(m.meal) + 1);
  const [logs, next] = await Promise.all([
    db
      .from("meal_logs")
      .select("meal_items(portion, menu:menus(kcal, carb, protein, fat, sodium))")
      .gte("eaten_at", `${m.date}T00:00:00+09:00`)
      .lt("eaten_at", `${addDays(m.date, 1)}T00:00:00+09:00`)
      .returns<{ meal_items: { portion: number; menu: MenuInfo }[] }[]>(),
    // 같은 날 식단표만 30줄이 넘을 수 있어, "더 늦은 끼니"를 조건으로 직접 묻는다
    db
      .from("weekly_menu")
      .select("id")
      .or(laterMeals.length ? `date.gt.${m.date},and(date.eq.${m.date},meal.in.(${laterMeals.join(",")}))` : `date.gt.${m.date}`)
      .limit(1),
  ]);
  const later = !!next.data?.length;
  // 식단표에 있고 기록에 없는 메뉴의 확인만 받는다 (다른 끼니·다른 날 메뉴 id는 버린다)
  const allowed = new Set(m.notLogged.map((x) => x.id));
  const clean = Object.fromEntries(Object.entries(statuses).filter(([id]) => allowed.has(Number(id))));
  return {
    date: m.date,
    meal: m.meal,
    eaten: m.eaten,
    offered: m.offered,
    statuses: clean,
    complete,
    daily: computeTargets(profile).daily,
    todayIntake: sumItems((logs.data ?? []).flatMap((l) => l.meal_items.map((i) => ({ menu: i.menu, portion: Number(i.portion) })))),
    hasNextMenu: later,
  };
}
