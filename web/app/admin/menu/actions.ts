"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/supabase/server";

type Result = { ok: boolean; msg: string };
const NOT_ADMIN: Result = { ok: false, msg: "관리자만 할 수 있어요. 관리자 계정으로 다시 로그인해 주세요." };

// 여기서 관리자인지 먼저 보고, 실제 쓰기는 RLS의 is_admin()이 한 번 더 막는다.
async function adminDb() {
  const session = await getSession();
  return session?.profile?.role === "admin" ? session.supabase : null;
}

// DB 에러 원문(영어)은 서버 로그에만 남기고 화면에는 사용자 말로 보여 준다
function failed(error: unknown): Result {
  console.error(error);
  return { ok: false, msg: "저장하지 못했어요. 잠시 뒤 다시 해 주세요." };
}

function done(msg: string): Result {
  revalidatePath("/admin/menu");
  return { ok: true, msg };
}

// 빈 칸이 0으로 바뀌지 않게 문자열이 있는지 먼저 본다
const num = z.string().trim().min(1).transform(Number).pipe(z.number().min(0).max(100000));
const MenuInput = z.object({
  name: z.string().trim().min(1).max(50),
  kcal: num,
  carb: num,
  protein: num,
  fat: num,
  sodium: num,
  price: z.preprocess((v) => (v === "" ? null : Number(v)), z.number().int().min(0).nullable()),
});

/** 식약처 DB에 없는 메뉴를 영양값과 함께 직접 등록한다. */
export async function addMenu(form: FormData): Promise<Result> {
  const d = MenuInput.safeParse(Object.fromEntries(form));
  if (!d.success) return { ok: false, msg: "메뉴 이름과 영양값(0 이상 숫자)을 확인해 주세요." };
  const db = await adminDb();
  if (!db) return NOT_ADMIN;
  const { error } = await db.from("menus").insert(d.data);
  if (error?.code === "23505") return { ok: false, msg: `이미 있는 메뉴 이름이에요: ${d.data.name}` };
  if (error) return failed(error);
  return done(`메뉴를 등록했어요: ${d.data.name}`);
}

/** 식약처 음식 DB에서 고른 음식을 메뉴로 등록한다. 같은 음식은 한 번만 (menu_for_food, 0002). */
export async function addMenuFromFood(code: string): Promise<Result> {
  const food = z.string().min(1).max(40).safeParse(code);
  if (!food.success) return { ok: false, msg: "음식을 다시 골라 주세요." };
  const db = await adminDb();
  if (!db) return NOT_ADMIN;
  const { data: had } = await db.from("menus").select("name").eq("food_code", food.data).maybeSingle<{ name: string }>();
  if (had) return { ok: true, msg: `이미 있는 메뉴예요: ${had.name}` };
  const { data: id, error } = await db.rpc("menu_for_food", { food: food.data });
  if (error) return failed(error);
  const { data: menu } = await db.from("menus").select("name").eq("id", id).single<{ name: string }>();
  return done(`메뉴를 등록했어요: ${menu?.name ?? ""}. 이제 식단표에 넣을 수 있어요.`);
}

const WeekInput = z.object({
  date: z.iso.date(),
  meal: z.enum(["breakfast", "lunch", "dinner"]),
  corner: z.string().trim().min(1).max(10),
  names: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
});

/** 한 끼니·코너의 메뉴 여러 개를 이름으로 한꺼번에 넣는다. 이미 들어 있는 메뉴는 건너뛴다. */
export async function addWeeklyMenus(input: z.input<typeof WeekInput>): Promise<Result> {
  const d = WeekInput.safeParse(input);
  if (!d.success) return { ok: false, msg: "날짜, 끼니, 코너, 메뉴를 확인해 주세요." };
  const db = await adminDb();
  if (!db) return NOT_ADMIN;
  const { date, meal, corner } = d.data;
  const names = [...new Set(d.data.names)];

  const { data: found, error } = await db.from("menus").select("id, name").in("name", names).returns<{ id: number; name: string }[]>();
  if (error) return failed(error);
  const missing = names.filter((n) => !found.some((m) => m.name === n));
  if (missing.length) return { ok: false, msg: `없는 메뉴예요: ${missing.join(", ")}. 아래 '메뉴 등록'에서 먼저 등록해 주세요.` };

  const { data: added, error: addError } = await db
    .from("weekly_menu")
    .upsert(
      found.map((m) => ({ date, meal, corner, menu_id: m.id })),
      { onConflict: "date,meal,corner,menu_id", ignoreDuplicates: true },
    )
    .select("id");
  if (addError) return failed(addError);
  const skipped = found.length - added.length;
  return done(`${added.length}개 넣었어요.${skipped ? ` 이미 있던 ${skipped}개는 건너뛰었어요.` : ""}`);
}

export async function deleteWeeklyMenu(id: number): Promise<Result> {
  const d = z.number().int().positive().safeParse(id);
  if (!d.success) return { ok: false, msg: "뺄 메뉴를 다시 골라 주세요." };
  const db = await adminDb();
  if (!db) return NOT_ADMIN;
  const { error } = await db.from("weekly_menu").delete().eq("id", d.data);
  if (error) return failed(error);
  return done("식단표에서 뺐어요.");
}

const RoleInput = z.object({
  id: z.coerce.number().int().positive(),
  hearing_role: z.enum(["staple", "main", "side", "soup", "drink", "unknown"]),
  hearing_relation: z.enum(["replace", "accompany", "unknown"]),
});

/** 메뉴 청문회의 열량 비교에 쓰는 역할을 고친다 (0003). */
export async function setHearingRole(form: FormData): Promise<void> {
  const d = RoleInput.safeParse(Object.fromEntries(form));
  if (!d.success) return;
  const db = await adminDb();
  if (!db) return;
  const { id, ...role } = d.data;
  const { error } = await db.from("menus").update(role).eq("id", id);
  if (error) failed(error);
  else done("");
}
