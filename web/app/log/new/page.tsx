import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { currentMeal, kstDate } from "@/lib/date";
import { createClient, getUser, supabaseConfigured } from "@/lib/supabase/server";
import type { Meal, Menu } from "@/lib/types";
import { MENU_COLS } from "@/lib/week";
import { LogForm } from "./LogForm";
import { Char, Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "기록" };

// 로그인 없이 열린다 (과제: 강사가 배포 URL에서 바로 입력 화면을 볼 수 있어야 함). 저장만 로그인 필요.
export default function NewLogPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewLog />
    </Suspense>
  );
}

async function NewLog() {
  await connection(); // 기본 끼니가 지금 시각에 따라 달라서 요청마다 렌더
  let menus: Menu[] = [];
  let loggedIn = false;
  const menuClasses: Partial<Record<Meal, number[]>> = {}; // 오늘 끼니별 식단표의 CNN 클래스 → 후보 가산점
  const menuExtras: Partial<Record<Meal, { id: number; name: string }[]>> = {}; // 오늘 식단표 중 모델 클래스가 없는 메뉴 → 추가 칩
  if (supabaseConfigured) {
    const supabase = await createClient();
    const [menuRes, todayRes, session] = await Promise.all([
      supabase.from("menus").select(MENU_COLS).order("name").returns<Menu[]>(),
      supabase
        .from("weekly_menu")
        .select("meal, menu:menus(id, name, model_class_id)")
        .eq("date", kstDate())
        .returns<{ meal: Meal; menu: { id: number; name: string; model_class_id: number | null } }[]>(),
      getUser(), // 로그인 여부만 본다: 프로필 조회는 왕복만 늘린다
    ]);
    menus = menuRes.data ?? [];
    for (const { meal, menu } of todayRes.data ?? []) {
      if (menu.model_class_id != null) (menuClasses[meal] ??= []).push(menu.model_class_id);
      else (menuExtras[meal] ??= []).push({ id: menu.id, name: menu.name });
    }
    loggedIn = session !== null;
  }
  return (
    <>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <h1 className="text-2xl text-brand">식판 기록</h1>
          <p className="text-sm text-gray-500">사진 찍기 → 자동으로 그린 칸 고치기 → 메뉴 확인 → 저장 순서예요.</p>
        </div>
        <Char name="chiikawa-chef" size={64} priority className="float shrink-0" />
      </div>
      <LogForm menus={menus} menuClasses={menuClasses} menuExtras={menuExtras} defaultMeal={currentMeal()} loggedIn={loggedIn} />
    </>
  );
}
