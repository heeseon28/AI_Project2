import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { kstDate } from "@/lib/date";
import { getUser } from "@/lib/supabase/server";
import { MEAL_LABEL } from "@/lib/types";
import { EditForm, type Log } from "./EditForm";
import { Loading } from "@/app/_components/Char";

export const metadata: Metadata = { title: "기록 수정" };

/** 저장한 기록 고치기: 끼니, 칸별 메뉴·양, 칸 빼기, 기록 삭제. */
export default function EditLogPage({ params }: PageProps<"/log/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <EditLog params={params} />
    </Suspense>
  );
}

async function EditLog({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const session = await getUser(); // 프로필은 안 쓰니 조회하지 않는다
  if (!session) redirect(`/login?next=/log/${id}`);
  const [logRes, menuRes] = await Promise.all([
    session.supabase
      .from("meal_logs")
      .select("id, eaten_at, meal, meal_items(id, portion, menu_id)")
      .eq("id", id)
      .order("id", { referencedTable: "meal_items" }) // 칸 번호가 매번 같게
      .maybeSingle<Log & { eaten_at: string }>(),
    session.supabase.from("menus").select("id, name").order("name").returns<{ id: number; name: string }[]>(),
  ]);
  const log = logRes.data;
  if (!log) notFound(); // 없거나 남의 기록(RLS)
  // 메뉴 목록 없이 폼을 그리면 선택 상자가 첫 메뉴를 가리켜 저장할 때 메뉴가 바뀐다
  if (menuRes.error) return <p className="text-sm text-gray-600">메뉴 목록을 불러오지 못했어요. 잠시 뒤 새로 고쳐 주세요.</p>;

  return (
    <>
      <div>
        <h1 className="text-xl font-bold">기록 고치기</h1>
        <p className="text-sm text-gray-500">
          {kstDate(new Date(log.eaten_at))} {MEAL_LABEL[log.meal]} 기록이에요. 바꾼 뒤 저장을 눌러 주세요.
        </p>
      </div>
      <Link href={`/log/${log.id}/hearing`} className="card block rounded-2xl p-3 text-center text-sm font-semibold">
        이 식사로 메뉴 청문회 열기
      </Link>
      <EditForm log={log} menus={menuRes.data ?? []} />
    </>
  );
}
