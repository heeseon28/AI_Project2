"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { normalize, rankFoods, spellings, substrings } from "@/lib/food-search";
import { createClient, getSession, supabaseConfigured } from "@/lib/supabase/server";
import type { Food } from "@/lib/types";

const portion = z.number().positive().max(3);
// 그 칸의 CNN top-1 (predictions 테이블, 사용자 수정률 집계용). 클래스에 연결된 메뉴가 없으면 menu_id null
const pred = z
  .object({ menu_id: z.number().int().positive().nullable(), confidence: z.number().min(0).max(1), model_version: z.string().min(1).max(60) })
  .optional();
// 칸마다 메뉴 id 또는 식약처 음식 코드("기타 · 직접 입력") 중 하나
const Item = z.union([
  z.object({ menu_id: z.number().int().positive(), portion, pred }),
  z.object({ food_code: z.string().min(1).max(40), portion, pred }),
]);
const Input = z.object({
  meal: z.enum(["breakfast", "lunch", "dinner"]),
  items: z.array(Item).min(1).max(12),
});

const SAVE_FAILED = "저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.";

export async function saveMeal(input: z.infer<typeof Input>): Promise<string | void> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return "메뉴를 하나 이상 골라 주세요.";
  const session = await getSession();
  if (!session) redirect("/login?next=/log/new");

  // 직접 입력한 음식은 menus 행으로 바꾼다 (처음이면 0002의 menu_for_food가 만든다). 기록을 만들기 전에 해서 실패해도 빈 기록이 안 남는다.
  const ids = await Promise.all(
    parsed.data.items.map((i) => ("menu_id" in i ? { data: i.menu_id, error: null } : session.supabase.rpc("menu_for_food", { food: i.food_code }))),
  );
  const idError = ids.find((r) => r.error)?.error;
  if (idError) {
    console.error("menu_for_food", idError); // DB 영문 오류는 로그에만 남기고 화면에는 사용자 말로
    return SAVE_FAILED;
  }

  const { data: log, error } = await session.supabase
    .from("meal_logs")
    .insert({ meal: parsed.data.meal })
    .select("id")
    .single();
  if (error) {
    console.error("meal_logs insert", error);
    return SAVE_FAILED;
  }

  const { data: items, error: itemsError } = await session.supabase
    .from("meal_items")
    .insert(parsed.data.items.map((i, k) => ({ menu_id: ids[k].data as number, portion: i.portion, meal_log_id: log.id })))
    .select("id"); // 넣은 순서대로 돌아온다
  if (itemsError) {
    console.error("meal_items insert", itemsError);
    const { error: undoError } = await session.supabase.from("meal_logs").delete().eq("id", log.id); // 빈 기록이 남지 않게
    if (undoError) console.error("meal_logs rollback", log.id, undoError);
    return SAVE_FAILED;
  }

  // 예측 기록은 수정률 집계용이라, 실패해도 사용자의 식사 기록은 살린다 (로그로 알 수 있게 남긴다)
  const preds = parsed.data.items.flatMap((i, k) =>
    i.pred ? [{ meal_item_id: items[k].id, predicted_menu_id: i.pred.menu_id, confidence: i.pred.confidence, model_version: i.pred.model_version }] : [],
  );
  if (preds.length) {
    const { error: predError } = await session.supabase.from("predictions").insert(preds);
    if (predError) console.error("predictions insert", log.id, predError);
  }
  redirect("/");
}

const FOOD_COLUMNS = "code, name, origin, serving, kcal, carb, protein, fat, sodium";

/** "기타 · 직접 입력": 식약처 음식 DB에서 이름으로 찾는다. 로그인 없이도 된다 (foods는 공개 읽기). DB 오류면 throw → 화면에 "검색하지 못했어요". */
export async function searchFoods(q: string): Promise<Food[]> {
  const term = normalize(String(q));
  if (term.length < 2 || !supabaseConfigured) return [];
  const terms = spellings(term); // "돈까스"로 "돈가스"도 찾는다
  const supabase = await createClient();
  const found = new Map<string, Food>();
  for (let L = term.length; L >= 2; L--) {
    const subs = substrings(terms, L);
    // 짧은 이름 먼저: 흔한 말("김밥")에서도 정확한 이름이 50개 안에 들어온다
    const { data, error } = await supabase
      .from("foods")
      .select(FOOD_COLUMNS)
      .or(subs.map((s) => `search.ilike.*${s}*`).join(","))
      .order("len")
      .order("rank")
      .limit(50)
      .returns<Food[]>();
    if (error) throw new Error(error.message);
    for (const f of rankFoods(data, terms, L)) if (!found.has(f.code)) found.set(f.code, f);
    if (found.size >= 5) break; // 충분하면 더 넓히지 않는다
  }
  return [...found.values()].slice(0, 10);
}
