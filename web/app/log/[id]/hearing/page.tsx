import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Char, Loading } from "@/app/_components/Char";
import { Courtroom } from "@/app/hearing/Courtroom";
import { loadMeal } from "@/lib/hearing/load";
import { providerInfo } from "@/lib/hearing/provider";
import { HEARING_COLS, toView } from "@/lib/hearing/view";
import { getSession } from "@/lib/supabase/server";
import { MEAL_LABEL } from "@/lib/types";

export const metadata: Metadata = { title: "메뉴 청문회" };

/** 저장한 내 식사로 메뉴 청문회. 가장 최근 회차가 있으면 이어서 보여 준다 */
export default function HearingPage({ params }: PageProps<"/log/[id]/hearing">) {
  return (
    <Suspense fallback={<Loading />}>
      <Hearing params={params} />
    </Suspense>
  );
}

async function Hearing({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const session = await getSession();
  if (!session) redirect(`/login?next=/log/${id}/hearing`);
  const meal = await loadMeal(session.supabase, id);
  if (!meal) notFound(); // 없거나 남의 기록(RLS)
  const { data: row } = await session.supabase
    .from("menu_hearings")
    .select(HEARING_COLS)
    .eq("meal_log_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const title = `${meal.date} ${MEAL_LABEL[meal.meal]} · ${meal.eaten.map((e) => e.menu.name).join(", ")}`;

  return (
    <>
      <div className="flex items-center gap-3">
        <Char name="kurimanju-tea" size={64} priority />
        <div>
          <h1 className="text-xl font-bold">메뉴 청문회</h1>
          <p className="text-sm text-gray-500">메뉴들이 내 선택을 따져요. 판결은 참고만, 다음 선택은 내가 해요.</p>
        </div>
      </div>
      <Courtroom
        initial={row ? toView(row, row.snapshot_hash !== meal.hash) : null}
        prep={{ mealLogId: id, title, notLogged: meal.notLogged.map((m) => ({ id: m.id, name: m.name })), provider: providerInfo() }}
      />
    </>
  );
}
