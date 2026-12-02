import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getSession } from "@/lib/supabase/server";
import { loadWeekData } from "@/lib/week";
import { StrategyCard } from "../_components/StrategyCard";
import { WeekCharts } from "./WeekCharts";

export const metadata: Metadata = { title: "분석" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<p className="text-sm text-gray-500">불러오는 중…</p>}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const session = await getSession();
  if (!session?.profile)
    return (
      <>
        <h1 className="text-xl font-bold">주간 분석</h1>
        <p className="text-sm text-gray-500">로그인하고 끼니를 기록하면 이번 주 영양 달성률, 최근 14일 칼로리, 다음 끼니 추천을 볼 수 있어요.</p>
        <Link href="/login?next=/dashboard" className="block rounded-xl bg-black p-3 text-center text-white">
          로그인하기
        </Link>
      </>
    );
  const week = await loadWeekData(session.supabase, session.profile);
  return (
    <>
      <h1 className="text-xl font-bold">주간 분석</h1>
      {week.history.some((d) => d.kcal > 0) ? (
        <WeekCharts week={week} />
      ) : (
        <section className="space-y-3 rounded-2xl border p-4 text-sm">
          <p>최근 14일 기록이 아직 없어요. 끼니를 기록하면 여기에 주간 달성률과 칼로리 차트가 생겨요.</p>
          <Link href="/log/new" className="block rounded-xl bg-black p-3 text-center text-white">
            식판 찍어서 기록하기
          </Link>
        </section>
      )}
      <StrategyCard week={week} />
    </>
  );
}
