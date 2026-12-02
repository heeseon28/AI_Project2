"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

const Id = z.coerce.number().int().positive();
const Item = z.object({ id: Id, menu_id: Id, portion: z.coerce.number().positive().max(3), remove: z.boolean() });

// 남의 기록은 RLS("own logs", "own items")가 막는다. 여기서는 입력 형식만 검사한다.
export async function updateLog(form: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  const id = Id.parse(form.get("id"));
  const meal = z.enum(["breakfast", "lunch", "dinner"]).parse(form.get("meal"));
  const items = form.getAll("item").map((v) =>
    Item.parse({ id: v, menu_id: form.get(`menu_${v}`), portion: form.get(`portion_${v}`), remove: form.has(`remove_${v}`) }),
  );
  const keep = items.filter((i) => !i.remove);
  if (!keep.length) return deleteLog(form); // 다 빼면 기록째 지운다

  const db = session.supabase;
  const removed = items.filter((i) => i.remove).map((i) => i.id);
  const results = await Promise.all([
    db.from("meal_logs").update({ meal }).eq("id", id),
    ...keep.map((i) => db.from("meal_items").update({ menu_id: i.menu_id, portion: i.portion }).eq("id", i.id).eq("meal_log_id", id)),
    ...(removed.length ? [db.from("meal_items").delete().in("id", removed).eq("meal_log_id", id)] : []),
  ]);
  const error = results.find((r) => r.error)?.error;
  if (error) throw new Error(error.message);
  redirect("/");
}

export async function deleteLog(form: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  const { error } = await session.supabase.from("meal_logs").delete().eq("id", Id.parse(form.get("id"))); // meal_items는 cascade
  if (error) throw new Error(error.message);
  redirect("/");
}
