import { connection } from "next/server";
import { Suspense } from "react";
import { currentMeal, kstDate } from "@/lib/date";
import { createClient, getSession, supabaseConfigured } from "@/lib/supabase/server";
import type { Meal, Menu } from "@/lib/types";
import { LogForm } from "./LogForm";

// 로그인 없이 열린다 (과제: 강사가 배포 URL에서 바로 입력 화면을 볼 수 있어야 함). 저장만 로그인 필요.
export default function NewLogPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">불러오는 중…</p>}>
      <NewLog />
    </Suspense>
  );
}

async function NewLog() {
  await connection(); // 기본 끼니가 지금 시각에 따라 달라서 요청마다 렌더
  let menus: Menu[] = [];
  let loggedIn = false;
  const menuClasses: Partial<Record<Meal, number[]>> = {}; // 오늘 끼니별 식단표의 CNN 클래스 → 후보 가산점
  if (supabaseConfigured) {
    const supabase = await createClient();
    const [menuRes, todayRes] = await Promise.all([
      supabase.from("menus").select("*").order("name").returns<Menu[]>(),
      supabase
        .from("weekly_menu")
        .select("meal, menu:menus(model_class_id)")
        .eq("date", kstDate())
        .returns<{ meal: Meal; menu: { model_class_id: number | null } }[]>(),
    ]);
    menus = menuRes.data ?? [];
    for (const r of todayRes.data ?? []) if (r.menu.model_class_id != null) (menuClasses[r.meal] ??= []).push(r.menu.model_class_id);
    loggedIn = (await getSession()) !== null;
  }
  return (
    <>
      <h1 className="text-xl font-bold">식판 인식</h1>
      <LogForm menus={menus} menuClasses={menuClasses} defaultMeal={currentMeal()} loggedIn={loggedIn} />
    </>
  );
}
