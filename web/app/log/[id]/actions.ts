"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

const Id = z.coerce.number().int().positive();
const Base = { id: Id, portion: z.coerce.number().positive().max(3), remove: z.boolean() };
// 칸마다 메뉴 id 또는 "기타 · 직접 입력"으로 새로 고른 식약처 음식 코드
const Item = z.union([z.object({ ...Base, food_code: z.string().min(1).max(40) }), z.object({ ...Base, menu_id: Id })]);
const SAVE_FAILED = "저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.";

// 남의 기록은 RLS("own logs", "own items")가 막는다. 여기서는 입력 형식만 검사한다.
export async function updateLog(_prev: string | null, form: FormData): Promise<string | null> {
  const session = await getSession();
  if (!session) redirect("/login");
  const id = Id.safeParse(form.get("id"));
  const meal = z.enum(["breakfast", "lunch", "dinner"]).safeParse(form.get("meal"));
  const items = form.getAll("item").map((v) =>
    Item.safeParse({
      id: v,
      menu_id: form.get(`menu_${v}`),
      food_code: form.get(`food_${v}`),
      portion: form.get(`portion_${v}`),
      remove: form.has(`remove_${v}`),
    }),
  );
  if (!id.success || !meal.success || !items.length || items.some((i) => !i.success)) return "입력을 확인해 주세요. 페이지를 새로 고친 뒤 다시 해 주세요.";
  const parsed = items.map((i) => i.data!);
  const keep = parsed.filter((i) => !i.remove);
  // 다 빼고 저장하면 기록이 통째로 사라지는 실수를 막는다. 지우기는 확인을 거치는 삭제 버튼으로만
  if (!keep.length) return "칸을 다 빼면 저장할 수 없어요. 기록을 지우려면 '이 기록 삭제'를 눌러 주세요.";

  const db = session.supabase;
  // 직접 입력한 음식은 menus 행으로 바꾼다 (처음이면 0002의 menu_for_food가 만든다). 고치기 전에 해서 실패해도 기록은 그대로다.
  const ids = await Promise.all(keep.map((i) => ("menu_id" in i ? { data: i.menu_id, error: null } : db.rpc("menu_for_food", { food: i.food_code }))));
  const idError = ids.find((r) => r.error)?.error;
  if (idError) {
    console.error("menu_for_food", idError);
    return SAVE_FAILED;
  }

  const removed = parsed.filter((i) => i.remove).map((i) => i.id);
  const results = await Promise.all([
    db.from("meal_logs").update({ meal: meal.data }).eq("id", id.data),
    ...keep.map((i, k) =>
      db
        .from("meal_items")
        .update({ menu_id: ids[k].data as number, portion: i.portion })
        .eq("id", i.id)
        .eq("meal_log_id", id.data),
    ),
    ...(removed.length ? [db.from("meal_items").delete().in("id", removed).eq("meal_log_id", id.data)] : []),
  ]);
  const error = results.find((r) => r.error)?.error;
  if (error) {
    console.error("updateLog", id.data, error);
    return SAVE_FAILED;
  }
  redirect("/");
}

export async function deleteLog(_prev: string | null, form: FormData): Promise<string | null> {
  const session = await getSession();
  if (!session) redirect("/login");
  const id = Id.safeParse(form.get("id"));
  if (!id.success) return "입력을 확인해 주세요. 페이지를 새로 고친 뒤 다시 해 주세요.";
  const { error } = await session.supabase.from("meal_logs").delete().eq("id", id.data); // meal_items는 cascade
  if (error) {
    console.error("deleteLog", id.data, error);
    return "지우지 못했어요. 잠시 뒤 다시 눌러 주세요.";
  }
  redirect("/");
}
