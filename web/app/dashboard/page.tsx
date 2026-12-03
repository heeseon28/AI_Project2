import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getSession } from "@/lib/supabase/server";
import { loadWeekData } from "@/lib/week";
import { StrategyCard } from "../_components/StrategyCard";
import { WeekCharts } from "./WeekCharts";
import { Char, Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "분석" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const session = await getSession();
  if (!session?.profile)
    return (
      <>
        <div className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl text-brand">주간 분석</h1>
        <Char name="hachiware-sandwich" size={56} priority className="float" />
      </div>
        <p className="text-sm text-gray-500">로그인하고 끼니를 기록하면 이번 주 영양 달성률, 최근 14일 칼로리, 다음 끼니 추천을 볼 수 있어요.</p>
        <Link href="/login?next=/dashboard" className="block rounded-2xl btn-primary p-3 font-semibold text-center text-white">
          로그인하기
        </Link>
      </>
    );
  const week = await loadWeekData(session.supabase, session.profile);
  return (
    <>
      <div className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl text-brand">주간 분석</h1>
        <Char name="hachiware-sandwich" size={56} priority className="float" />
      </div>
      {week.history.some((d) => d.kcal > 0) ? (
        <WeekCharts week={week} />
      ) : (
        <section className="space-y-3 card p-4 text-sm">
          <p>최근 14일 기록이 아직 없어요. 끼니를 기록하면 여기에 주간 달성률과 칼로리 차트가 생겨요.</p>
          <Link href="/log/new" className="block rounded-2xl btn-primary p-3 font-semibold text-center text-white">
            식판 찍어서 기록하기
          </Link>
        </section>
      )}
      <StrategyCard week={week} />
    </>
  );
}
