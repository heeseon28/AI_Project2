"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getUser } from "@/lib/supabase/server";

const optionalNum = (min: number, max: number) =>
  z.preprocess((v) => (v === "" ? null : Number(v)), z.number().min(min).max(max).nullable());

const Input = z.object({
  sex: z.preprocess((v) => (v === "" ? null : v), z.enum(["male", "female"]).nullable()),
  weight_kg: optionalNum(30, 200),
  body_fat_pct: optionalNum(3, 60),
  activity_level: z.coerce.number().min(1.2).max(1.9),
  goal_mode: z.enum(["maintain", "muscle", "fat_loss", "exam"]),
});

export type SaveResult = { ok: boolean; text: string } | null;

export async function saveProfile(_prev: SaveResult, form: FormData): Promise<SaveResult> {
  const session = await getUser(); // 프로필은 안 쓰니 조회하지 않는다
  if (!session) redirect("/login?next=/profile");
  const parsed = Input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, text: "입력값을 확인해 주세요. 체중은 30~200kg, 체지방률은 3~60%예요." };
  // 개인 목표는 둘 다 있어야 계산된다 (computeTargets). 하나만 넣으면 아무것도 안 바뀌어서 헷갈린다
  if ((parsed.data.weight_kg == null) !== (parsed.data.body_fat_pct == null)) {
    return { ok: false, text: "개인 목표는 체중과 체지방률을 둘 다 넣어 주세요. 둘 다 비우면 기본 기준을 써요." };
  }
  const { error } = await session.supabase.from("profiles").update(parsed.data).eq("id", session.user.id);
  if (error) {
    console.error("profile", error.message);
    return { ok: false, text: "저장하지 못했어요. 잠시 뒤 다시 해 주세요." };
  }
  refresh(); // 아래 하루 목표 카드도 새 값으로
  return { ok: true, text: "저장했어요. 하루 목표에 바로 반영돼요." };
}
