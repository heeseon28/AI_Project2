import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, currentMeal, kstDate, weekStart } from "@/lib/date";
import { HISTORY_DAYS } from "@/lib/forecast";
import { add, computeTargets, sumItems, ZERO, type Targets } from "@/lib/nutrition";
import type { Meal, Menu, Nutrients, Profile, WeeklyMenuRow } from "@/lib/types";

const MEAL_ORDER: Meal[] = ["breakfast", "lunch", "dinner"];

export type LogWithItems = {
  id: number;
  eaten_at: string;
  meal: Meal;
  meal_items: { portion: number; menu: Menu }[];
};

export type WeekData = {
  today: string;
  targets: Targets;
  history: Nutrients[]; // 최근 14일 일별 합계, 마지막이 오늘
  historyDates: string[];
  eatenThisWeek: Nutrients;
  todayLogs: LogWithItems[];
  candidates: WeeklyMenuRow[]; // 이번 주 아직 안 지난 끼니의 메뉴
};

// Menu 타입에 있는 열만 (food_code·hearing_* 등은 이 화면에서 안 쓴다)
export const MENU_COLS = "id, name, price, model_class_id, kcal, carb, protein, fat, sodium";

/** 홈과 대시보드가 같이 쓰는 데이터. 서버 컴포넌트에서 호출한다. 프로필이 없으면 null. */
export async function loadWeekData(supabase: SupabaseClient, userId: string): Promise<WeekData | null> {
  const today = kstDate();
  const from = addDays(today, -(HISTORY_DAYS - 1));
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);

  // 프로필도 같이: 따로 먼저 읽으면 왕복이 한 번 늘어난다
  const [profileRes, logsRes, menuRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle<Profile>(),
    supabase
      .from("meal_logs")
      .select(`id, eaten_at, meal, meal_items(portion, menu:menus(${MENU_COLS}))`)
      .gte("eaten_at", `${from}T00:00:00+09:00`)
      .order("eaten_at")
      .returns<LogWithItems[]>(),
    supabase
      .from("weekly_menu")
      .select(`date, meal, corner, menu:menus(${MENU_COLS})`)
      .gte("date", today)
      .lte("date", sunday)
      .returns<WeeklyMenuRow[]>(),
  ]);
  if (!profileRes.data) return null;
  if (logsRes.error) throw logsRes.error;
  if (menuRes.error) throw menuRes.error;

  const historyDates = Array.from({ length: HISTORY_DAYS }, (_, i) => addDays(from, i));
  const byDate = new Map(historyDates.map((d) => [d, ZERO]));
  for (const log of logsRes.data) {
    const d = kstDate(new Date(log.eaten_at));
    byDate.set(d, add(byDate.get(d) ?? ZERO, sumItems(log.meal_items)));
  }
  const history = historyDates.map((d) => byDate.get(d)!);
  const eatenThisWeek = historyDates.filter((d) => d >= monday).reduce((a, d) => add(a, byDate.get(d)!), ZERO);

  const nowIdx = MEAL_ORDER.indexOf(currentMeal());
  const candidates = menuRes.data.filter((r) => r.date > today || MEAL_ORDER.indexOf(r.meal) >= nowIdx);

  return {
    today,
    targets: computeTargets(profileRes.data),
    history,
    historyDates,
    eatenThisWeek,
    todayLogs: logsRes.data.filter((l) => kstDate(new Date(l.eaten_at)) === today),
    candidates,
  };
}
