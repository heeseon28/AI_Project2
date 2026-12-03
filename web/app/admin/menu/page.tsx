import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { addDays, kstDate, weekStart } from "@/lib/date";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";
import { MenuRegister, WeeklyMenuEditor, type Row } from "./MenuAdmin";
import { HearingRoles, type RoleRow } from "./HearingRoles";
import { Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "식단표 관리" };

// PRD F10: 주간 식단표 입력. 메뉴 100개 같은 대량 등록은 Supabase 대시보드 CSV 임포트가 빠르다.
export default function AdminMenuPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AdminMenu />
    </Suspense>
  );
}

async function AdminMenu() {
  if (!supabaseConfigured) notFound();
  const supabase = await createClient();
  const today = kstDate();
  const days = Array.from({ length: 14 }, (_, i) => addDays(weekStart(today), i)); // 이번 주 + 다음 주
  const [{ data: menus }, { data: rows }, { data: roles }] = await Promise.all([
    supabase.from("menus").select("name").order("name").returns<{ name: string }[]>(),
    supabase
      .from("weekly_menu")
      .select("id, date, meal, corner, menu:menus(name)")
      .gte("date", days[0])
      .lte("date", days[13])
      .order("date")
      .order("meal")
      .order("corner")
      .order("id")
      .returns<Row[]>(),
    // 0003_hearing.sql 실행 전이면 에러 → 역할 칸을 숨긴다
    supabase.from("menus").select("id, name, hearing_role, hearing_relation").order("name").returns<RoleRow[]>(),
  ]);

  return (
    <>
      <h1 className="text-xl font-bold">식단표 관리</h1>
      <WeeklyMenuEditor menus={menus?.map((m) => m.name) ?? []} rows={rows ?? []} days={days} today={today} />
      <MenuRegister />
      {roles && <HearingRoles menus={roles} />}
    </>
  );
}
